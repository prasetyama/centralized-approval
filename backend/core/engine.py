"""
Workflow Engine
===============
Central engine that processes all approval workflow operations.
Handles: submit_request, approve_step, reject_step, revise_request.
All approval logic is centralized here — modules should NOT implement their own approval logic.
"""
import json
import urllib.request
from datetime import timedelta
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from django.conf import settings
from rest_framework.exceptions import ValidationError
import logging

from core.models import (
    Module, WorkflowDefinition, WorkflowStepDefinition,
    ApprovalRequest, ApprovalStep, AuditLog, User, Division, Department,
    Company, OrganizationStructure, Brand, RequestWatcher
)
from core.state_machine import can_transition
from core import email_service


class WorkflowEngine:
    """
    not in individual modules.
    """

    @staticmethod
    def _evaluate_conditions(payload, conditions):
        """
        Evaluate a list of conditions against a JSON payload.
        Conditions format: [{'field': 'key', 'operator': '>', 'value': 100}]
        """
        if not conditions:
            return True

        for condition in conditions:
            field = condition.get('field')
            operator = condition.get('operator')
            target_value = condition.get('value')
            
            # Get value from payload (supports nested keys if needed, but let's keep it simple for now)
            actual_value = payload.get(field)

            # Type conversion/inference
            try:
                if isinstance(target_value, bool):
                    actual_value = bool(actual_value)
                elif isinstance(target_value, (int, float)):
                    actual_value = float(actual_value)
                    target_value = float(target_value)
                else:
                    actual_value = str(actual_value) if actual_value is not None else ""
                    target_value = str(target_value)
            except (ValueError, TypeError):
                # If conversion fails, the condition is not met
                return False

            # Comparison logic
            if operator == '==':
                if not (actual_value == target_value): return False
            elif operator == '!=':
                if not (actual_value != target_value): return False
            elif operator == '>':
                if not (actual_value > target_value): return False
            elif operator == '<':
                if not (actual_value < target_value): return False
            elif operator == '>=':
                if not (actual_value >= target_value): return False
            elif operator == '<=':
                if not (actual_value <= target_value): return False
            else:
                return False # Unknown operator
        
        return True

    @staticmethod
    def _insert_adhoc_step(approval_request, after_step, adhoc_user, created_by, step_name=None, notes=''):
        """
        Insert a 1-level ad-hoc approval step immediately after `after_step`.
        Shifts all subsequent steps by +1 in descending order to avoid unique_together collisions.
        """
        subsequent_steps = list(
            ApprovalStep.objects.filter(
                request=approval_request,
                step_order__gt=after_step.step_order
            ).order_by('-step_order')
        )
        for s in subsequent_steps:
            s.step_order += 1
            s.save(update_fields=['step_order'])

        new_order = after_step.step_order + 1
        user_display = adhoc_user.get_full_name() or adhoc_user.username
        adhoc_step = ApprovalStep.objects.create(
            request=approval_request,
            step_order=new_order,
            name=(step_name or '').strip() or f"Ad-Hoc Approval ({user_display})",
            approver_type=WorkflowStepDefinition.ApproverType.USER,
            assigned_to=adhoc_user,
            user_required=adhoc_user,
            status=ApprovalStep.StepStatus.PENDING,
            allow_adhoc=False,
            is_adhoc=True,
            adhoc_created_by=created_by,
            step_data={'adhoc_notes': notes.strip()} if notes and notes.strip() else {},
        )
        return adhoc_step

    @staticmethod
    def _remove_adhoc_steps(approval_request):
        """
        Delete any dynamically inserted ad-hoc steps (is_adhoc=True) and re-index
        remaining steps sequentially (1, 2, ..., N).
        """
        adhoc_qs = ApprovalStep.objects.filter(request=approval_request, is_adhoc=True)
        if not adhoc_qs.exists():
            return
        adhoc_qs.delete()
        remaining = list(ApprovalStep.objects.filter(request=approval_request).order_by('step_order'))
        for idx, s in enumerate(remaining, start=1):
            if s.step_order != idx:
                s.step_order = idx
                s.save(update_fields=['step_order'])

    @staticmethod
    def _activate_next_step(approval_request):
        """
        Find and activate the next non-skipped step.
        If no more steps, mark the request as APPROVED.
        Sends email notification to the next approver, or final approved email to requester.
        """
        next_step = ApprovalStep.objects.filter(
            request=approval_request,
            step_order__gt=approval_request.current_step
        ).order_by('step_order').first()

        while next_step and next_step.status == ApprovalStep.StepStatus.SKIPPED:
            approval_request.current_step = next_step.step_order
            next_step = ApprovalStep.objects.filter(
                request=approval_request,
                step_order__gt=approval_request.current_step
            ).order_by('step_order').first()

        if next_step:
            next_step.status = ApprovalStep.StepStatus.WAITING
            next_step.save(update_fields=['status'])
            approval_request.current_step = next_step.step_order
            approval_request.save(update_fields=['current_step', 'updated_at'])
            # Notify next approver via email after commit
            _captured_step = next_step
            transaction.on_commit(lambda: email_service.send_step_notification(_captured_step))
            return False  # Not finished
        else:
            # Final step reached
            if not can_transition(approval_request.status, ApprovalRequest.Status.APPROVED):
                raise ValidationError("Invalid state transition to APPROVED.")
            approval_request.status = ApprovalRequest.Status.APPROVED
            approval_request.save(update_fields=['status', 'updated_at'])
            # Notify requester that request is fully approved
            _captured_req = approval_request
            transaction.on_commit(lambda: email_service.send_final_approved_notification(_captured_req))
            return True  # Finished

    @staticmethod
    def notify_external_system(approval_request, dlvdate=None, acted_step=None, approver=None):
        """
        Notify the external system about a status change.
        Supports WEBHOOK (HTTP POST) and DATABASE (Direct SQL Update).
        """
        module = approval_request.module
        
        if module.notification_strategy == 'WEBHOOK' and module.callback_url:
            WorkflowEngine._notify_webhook(approval_request, dlvdate=dlvdate, acted_step=acted_step, approver=approver)
        elif module.notification_strategy == 'DATABASE' and module.db_type:
            WorkflowEngine._notify_database(approval_request)

    @staticmethod
    def _notify_webhook(approval_request, dlvdate=None, acted_step=None, approver=None):
        """Send a notification to the source module's callback URL."""
        module = approval_request.module
        # Dynamic status mapping
        status_key = approval_request.status
        if status_key == ApprovalRequest.Status.IN_PROGRESS:
            status_key = f"IN_PROGRESS_{approval_request.current_step}"
        
        external_status = module.status_mapping.get(status_key, approval_request.status)

        approved_by_val = None
        if isinstance(approver, str):
            approved_by_val = approver
        elif hasattr(approver, 'username'):
            approved_by_val = approver.username
        elif isinstance(approver, dict):
            approved_by_val = approver.get('username') or approver.get('name') or str(approver)
        elif approver is not None:
            approved_by_val = str(approver)

        payload = {
            'request_id': approval_request.id,
            'reference_id': approval_request.reference_id,
            'module_code': module.code,
            'status': approval_request.status,
            'external_status': external_status,
            'current_step': approval_request.current_step,
            'updated_at': approval_request.updated_at.isoformat(),
            'approved_by': approved_by_val,
        }

        if dlvdate:
            payload['dlvdate'] = dlvdate

        # Include details of the current or acted step
        step_obj = acted_step or approval_request.steps.filter(
            step_order=approval_request.current_step
        ).first()

        if step_obj:
            step_dict = {
                'order': step_obj.step_order,
                'name': step_obj.name,
                'status': step_obj.status,
                'approver': step_obj.assigned_to.username if step_obj.assigned_to else None,
                'comments': step_obj.comments,
            }
            if dlvdate:
                step_dict['dlvdate'] = dlvdate
            payload['step'] = step_dict

        try:
            req = urllib.request.Request(
                module.callback_url,
                data=json.dumps(payload).encode('utf-8'),
                headers={'Content-Type': 'application/json'},
                method='POST'
            )
            with urllib.request.urlopen(req, timeout=10) as response:
                pass
        except Exception as e:
            logging.getLogger(__name__).error(
                "[Core.Engine] Failed to notify external system (WEBHOOK) for request %s: %s", 
                approval_request.id, str(e), exc_info=True
            )
            print(f"Failed to notify external system (WEBHOOK): {e}")

    @staticmethod
    def _notify_database(approval_request):
        """Directly update the external system's database."""
        module = approval_request.module
        
        # This requires additional drivers (e.g., mysqlclient, psycopg2)
        # For now, we'll implement logic that can be extended
        try:
            if module.db_type == 'mysql':
                import MySQLdb
                conn = MySQLdb.connect(
                    host=module.db_host,
                    port=module.db_port or 3306,
                    user=module.db_user,
                    passwd=module.db_password,
                    db=module.db_name
                )
            elif module.db_type == 'postgresql':
                import psycopg2
                conn = psycopg2.connect(
                    host=module.db_host,
                    port=module.db_port or 5432,
                    user=module.db_user,
                    password=module.db_password,
                    dbname=module.db_name
                )
            else:
                print(f"Unsupported database type: {module.db_type}")
                return

            cursor = conn.cursor()
            
            # Map workflow steps to external status values using module.status_mapping
            status_key = approval_request.status
            if status_key == ApprovalRequest.Status.IN_PROGRESS:
                # Support granular mapping per step (e.g., "IN_PROGRESS_1")
                status_key = f"IN_PROGRESS_{approval_request.current_step}"
            
            # Use mapped value if exists, otherwise fallback to original status
            update_value = module.status_mapping.get(status_key, approval_request.status)

            query = f"UPDATE {module.db_table_name} SET {module.db_flag_column} = %s WHERE {module.db_reference_column} = %s"
            cursor.execute(query, (update_value, approval_request.reference_id))
            conn.commit()
            conn.close()
        except Exception as e:
            logging.getLogger(__name__).error(
                "[Core.Engine] Failed to notify external system (DATABASE) for request %s: %s", 
                approval_request.id, str(e), exc_info=True
            )
            print(f"Failed to notify external system (DATABASE): {e}")


    @staticmethod
    def get_org_approval_chain(requester, company_code=None, target_department=None):
        """
        Resolve the approval hierarchy chain for REQ_DEPT_HEAD based on the target_department
        (or requester's Department if target_department is not provided):
        approvers (Approver 1 -> Approver 2 -> Approver 3),
        falling back to reports_to traversal in aw_organization_structure.
        Returns a list of dicts: [{'user': User, 'title': str, 'level_order': int, 'is_dept_head': bool}]
        """
        if not requester and not target_department:
            return []

        # 1. Look up the department (explicit target_department overrides requester's department)
        req_org = OrganizationStructure.objects.filter(user=requester).select_related('department', 'company').first() if requester else None
        dept = target_department
        if not dept:
            if req_org and req_org.department:
                dept = req_org.department
            elif requester and hasattr(requester, 'department') and requester.department:
                dept = Department.objects.filter(
                    Q(name=requester.department) | Q(code=requester.department)
                ).first()

        # 2. Check simplified department approvers (approver_1, approver_2, approver_3)
        if dept and (dept.approver_1 or dept.approver_2 or dept.approver_3):
            chain = []
            candidates = [
                (1, dept.approver_1, 'Approver 1'),
                (2, dept.approver_2, 'Approver 2'),
                (3, dept.approver_3, 'Approver 3'),
            ]
            active_levels = [lvl for lvl, usr, _ in candidates if usr]
            highest_level = max(active_levels) if active_levels else 2

            for lvl, app_user, label in candidates:
                if not app_user:
                    continue
                # If requester is one of the approvers, skip this step so they don't approve their own request
                if requester and app_user.id == requester.id:
                    continue
                if any(link['user'].id == app_user.id for link in chain):
                    continue

                chain.append({
                    'user': app_user,
                    'title': f"{label}",
                    'level_order': lvl,
                    'is_dept_head': (lvl == highest_level or (lvl == 2 and not dept.approver_3)),
                })

            if chain:
                return chain

        # 3. Fallback: Traverse legacy reports_to hierarchy in OrganizationStructure
        chain = []
        visited = set()

        # Determine company filter
        company = None
        if company_code:
            company = Company.objects.filter(code=company_code).first()
        if not company and req_org and req_org.company:
            company = req_org.company

        if target_department:
            start_qs = OrganizationStructure.objects.filter(
                department=target_department,
                user__is_active=True,
            ).select_related('user', 'reports_to', 'department', 'company').order_by('level_order', 'id')
            if company:
                start_qs = start_qs.filter(company=company)
            start_node = start_qs.first()
            if not start_node:
                return []
            current_user = start_node.user
            if start_node.user.is_approver and (not requester or start_node.user.id != requester.id):
                chain.append({
                    'user': start_node.user,
                    'title': start_node.position_title or (start_node.user.get_full_name() or start_node.user.username),
                    'level_order': start_node.level_order or 1,
                    'is_dept_head': start_node.is_dept_head,
                })
                if start_node.is_dept_head:
                    return chain
        else:
            current_user = requester

        while current_user and current_user.id not in visited:
            visited.add(current_user.id)

            qs = OrganizationStructure.objects.filter(user=current_user).select_related('reports_to', 'department', 'company')
            if company:
                qs = qs.filter(company=company)

            node = qs.first()
            if not node or not node.reports_to:
                break

            manager_user = node.reports_to
            if manager_user.id in visited:
                break

            mgr_qs = OrganizationStructure.objects.filter(user=manager_user)
            if company:
                mgr_qs = mgr_qs.filter(company=company)
            mgr_node = mgr_qs.first()

            chain.append({
                'user': manager_user,
                'title': mgr_node.position_title if mgr_node else (manager_user.get_full_name() or manager_user.username),
                'level_order': mgr_node.level_order if mgr_node else 1,
                'is_dept_head': mgr_node.is_dept_head if mgr_node else False,
            })

            current_user = manager_user
            if mgr_node and mgr_node.is_dept_head:
                break

        return chain

    # @staticmethod
    # def get_dept_approval_chain(department, company_code=None, requester=None):
    #     """
    #     Traverse the master OrganizationStructure table or Department approvers to resolve the approval hierarchy chain
    #     for a specific department (e.g. Purchasing).
    #     Returns a list of dicts: [{'user': User, 'title': str, 'level_order': int, 'is_dept_head': bool}]
    #     """
    #     if not department:
    #         return []

    #     # Check simplified department approvers
    #     if department and (department.approver_1 or department.approver_2 or department.approver_3):
    #         chain = []
    #         candidates = [
    #             (1, department.approver_1, 'Approver 1'),
    #             (2, department.approver_2, 'Approver 2'),
    #             (3, department.approver_3, 'Approver 3'),
    #         ]
    #         active_levels = [lvl for lvl, usr, _ in candidates if usr]
    #         highest_level = max(active_levels) if active_levels else 2

    #         for lvl, app_user, label in candidates:
    #             if not app_user:
    #                 continue
    #             if requester and app_user.id == requester.id:
    #                 continue
    #             if any(link['user'].id == app_user.id for link in chain):
    #                 continue

    #             chain.append({
    #                 'user': app_user,
    #                 'title': f"{department.name} - ",
    #                 'level_order': lvl,
    #                 'is_dept_head': (lvl == highest_level or (lvl == 2 and not department.approver_3)),
    #             })

    #         if chain:
    #             return chain

    #     company = None
    #     if company_code:
    #         company = Company.objects.filter(code=company_code).first()
    #     if not company and requester:
    #         req_org = OrganizationStructure.objects.filter(user=requester).select_related('company').first()
    #         if req_org and req_org.company:
    #             company = req_org.company

    #     # Find starting node in target department
    #     qs = OrganizationStructure.objects.filter(department=department).select_related('user', 'reports_to', 'company')
    #     if company:
    #         qs = qs.filter(company=company)

    #     start_node = qs.order_by('level_order').first()
    #     if not start_node or not start_node.user:
    #         return []

    #     chain = []
    #     visited = set()
    #     current_user = start_node.user

    #     # If requester is the starting node in department, skip requester to start from their manager
    #     if requester and current_user.id == requester.id:
    #         if start_node.reports_to:
    #             current_user = start_node.reports_to
    #         else:
    #             return []


    #     while current_user and current_user.id not in visited:
    #         visited.add(current_user.id)

    #         node_qs = OrganizationStructure.objects.filter(user=current_user).select_related('reports_to', 'department', 'company')
    #         if company:
    #             node_qs = node_qs.filter(company=company)
    #         node = node_qs.first()

    #         chain.append({
    #             'user': current_user,
    #             'title': node.position_title if node else (current_user.get_full_name() or current_user.username),
    #             'level_order': node.level_order if node else 1,
    #             'is_dept_head': node.is_dept_head if node else False,
    #         })

    #         if node and node.is_dept_head:
    #             break

    #         if not node or not node.reports_to:
    #             break

    #         current_user = node.reports_to

    #     return chain

    @staticmethod
    def _resolve_department(department_value):
        """Resolve a Department instance from an ID, code, or name."""
        if not department_value:
            return None
        if isinstance(department_value, Department):
            return department_value

        raw = str(department_value).strip()
        if not raw:
            return None

        dept = None
        if raw.isdigit():
            dept = Department.objects.filter(id=int(raw)).first()
        if not dept:
            dept = Department.objects.filter(Q(code__iexact=raw) | Q(name__iexact=raw)).first()
        return dept

    @staticmethod
    @transaction.atomic
    def submit_request(module_code, workflow_id, requester, title, payload,
                       description='', priority='MEDIUM', reference_id='',
                       division_id=None, department=None, ip_address=None, watcher_ids=None):
        """
        Submit a new approval request from any module.
        Creates the ApprovalRequest and generates all ApprovalStep instances
        based on the WorkflowDefinition.
        """
        # Validate module
        try:
            module = Module.objects.get(code=module_code, is_active=True)
        except Module.DoesNotExist:
            raise ValidationError(f"Module '{module_code}' not found or inactive.")

        # Validate workflow
        try:
            workflow = WorkflowDefinition.objects.get(
                id=workflow_id, module=module, is_active=True
            )
        except WorkflowDefinition.DoesNotExist:
            raise ValidationError(f"Workflow ID {workflow_id} not found or inactive for module '{module_code}'.")

        # Get step definitions
        step_defs = WorkflowStepDefinition.objects.filter(
            workflow=workflow
        ).order_by('step_order')

        if not step_defs.exists():
            raise ValidationError("Workflow has no step definitions configured.")

        dept_param = department
        if (not dept_param) and isinstance(payload, dict) and (workflow.id == 15 or 'pik' in (module.code or '').lower()):
            dept_param = payload.get('department')

        override_target_dept = None
        if dept_param is not None and str(dept_param).strip():
            override_target_dept = WorkflowEngine._resolve_department(dept_param)
            if not override_target_dept:
                raise ValidationError(f"Department '{dept_param}' not found.")

        # Create the approval request
        is_test_req = bool(
            email_service.is_sit_user(requester)
            or (isinstance(payload, dict) and payload.get('is_test'))
        )
        approval_request = ApprovalRequest.objects.create(
            reference_id=reference_id or f"{module_code}-{timezone.now().strftime('%Y%m%d%H%M%S')}",
            module=module,
            workflow=workflow,
            requester=requester,
            title=title,
            description=description,
            payload=payload,
            status=ApprovalRequest.Status.PENDING,
            current_step=1,
            priority=priority,
            division=division_id,
            is_test=is_test_req,
        )

        current_step_order = 1

        # Create approval steps from definitions
        for step_def in step_defs:
            # Check for REQ_DEPT_HEAD or PURCH_DEPT_HEAD to expand dynamic organization hierarchy chain
            if step_def.approver_type in (WorkflowStepDefinition.ApproverType.REQ_DEPT_HEAD, WorkflowStepDefinition.ApproverType.PURCH_DEPT_HEAD):
                company_code = payload.get('company_code')
                if step_def.approver_type == WorkflowStepDefinition.ApproverType.REQ_DEPT_HEAD:
                    org_chain = WorkflowEngine.get_org_approval_chain(
                        requester,
                        company_code=company_code,
                        target_department=override_target_dept,
                    )
                else:
                    purch_dept = step_def.target_department or Department.objects.filter(
                        Q(code__in=['DEPT_PURCHASING', 'PURCHASING', 'PROC', 'PURCH']) |
                        Q(name__icontains='Purchasing') |
                        Q(name__icontains='Procurement')
                    ).first()
                    org_chain = WorkflowEngine.get_dept_approval_chain(purch_dept, company_code=company_code, requester=requester) if purch_dept else []

                if org_chain:
                    for idx, link in enumerate(org_chain):
                        step_status = ApprovalStep.StepStatus.WAITING if current_step_order == 1 else ApprovalStep.StepStatus.PENDING
                        if step_def.approver_type == WorkflowStepDefinition.ApproverType.PURCH_DEPT_HEAD:
                            if link.get('is_dept_head'):
                                req_inputs = []
                            else:
                                req_inputs = [i for i in (step_def.required_inputs or []) if (i.get('key') if isinstance(i, dict) else i) != 'po_number']
                        elif step_def.approver_type == WorkflowStepDefinition.ApproverType.REQ_DEPT_HEAD:
                            if idx == 0:
                                # Approver pertama dalam struktur organisasi yang memilih quotation
                                req_inputs = step_def.required_inputs or []
                            else:
                                # Approver berikutnya (Dept Head, GM, dll.) tidak perlu memilih quotation lagi
                                req_inputs = [
                                    i for i in (step_def.required_inputs or [])
                                    if (i.get('key') if isinstance(i, dict) else i) not in ('approval_quotation', 'quotation_selection', 'selected_quotation')
                                ]
                        else:
                            req_inputs = step_def.required_inputs or []

                        ApprovalStep.objects.create(
                            request=approval_request,
                            step_order=current_step_order,
                            name=f"{step_def.name} - {link['title']}",
                            approver_type=step_def.approver_type,
                            assigned_to=link['user'],
                            user_required=link['user'],
                            target_department=(override_target_dept if step_def.approver_type == WorkflowStepDefinition.ApproverType.REQ_DEPT_HEAD else step_def.target_department),
                            required_inputs=req_inputs,
                            allow_adhoc=(step_def.allow_adhoc if idx == len(org_chain) - 1 else False),
                            adhoc_user=(step_def.adhoc_user if (step_def.allow_adhoc and idx == len(org_chain) - 1) else None),
                            status=step_status,
                        )
                        current_step_order += 1
                    continue
                else:
                    # Fallback to single Dept Head
                    assignee = None
                    if step_def.approver_type == WorkflowStepDefinition.ApproverType.REQ_DEPT_HEAD:
                        if override_target_dept:
                            dept = override_target_dept
                        else:
                            req_org = OrganizationStructure.objects.filter(user=requester).select_related('department', 'department__dept_head').first()
                            dept = req_org.department if req_org else None
                            if not dept and hasattr(requester, 'department') and requester.department:
                                dept = Department.objects.filter(Q(name=requester.department) | Q(code=requester.department)).first()
                        if dept:
                            assignee = dept.approver_2 or dept.approver_1 or dept.dept_head
                        else:
                            dept_node = OrganizationStructure.objects.filter(user__is_active=True, user__is_approver=True).select_related('user').first()
                            if dept_node:
                                assignee = dept_node.user
                    else:
                        purch_dept = step_def.target_department or Department.objects.filter(
                            Q(code__in=['DEPT_PURCHASING', 'PURCHASING', 'PROC', 'PURCH']) |
                            Q(name__icontains='Purchasing') |
                            Q(name__icontains='Procurement')
                        ).first()
                        if purch_dept and purch_dept.dept_head:
                            assignee = purch_dept.dept_head
                        else:
                            assignee = User.objects.filter(
                                Q(org_positions__department__name__icontains='Purchasing') |
                                Q(org_positions__department__name__icontains='Procurement') |
                                Q(user_roles__role__code__icontains='PURCHASING') |
                                Q(user_roles__role__code__icontains='PROCUREMENT'),
                                is_active=True, is_approver=True
                            ).distinct().first()

                    if step_def.approver_type == WorkflowStepDefinition.ApproverType.PURCH_DEPT_HEAD:
                        req_inputs = []
                    else:
                        req_inputs = step_def.required_inputs or []

                    step_status = ApprovalStep.StepStatus.WAITING if current_step_order == 1 else ApprovalStep.StepStatus.PENDING
                    ApprovalStep.objects.create(
                        request=approval_request,
                        step_order=current_step_order,
                        name=step_def.name,
                        approver_type=step_def.approver_type,
                        assigned_to=assignee,
                        target_department=(override_target_dept if step_def.approver_type == WorkflowStepDefinition.ApproverType.REQ_DEPT_HEAD else step_def.target_department),
                        required_inputs=req_inputs,
                        allow_adhoc=step_def.allow_adhoc,
                        adhoc_user=step_def.adhoc_user if step_def.allow_adhoc else None,
                        status=step_status,
                    )
                    current_step_order += 1
                    continue

            # Standard processing for non-REQ_DEPT_HEAD steps
            assignee = None
            if step_def.is_brand_conditional and step_def.master_workflow_criteria:
                payload_key = step_def.master_workflow_criteria.key_param_json
                master_code = payload.get(payload_key)
                if master_code:
                    try:
                        condition = Brand.objects.get(code=master_code, master_workflow_condition=step_def.master_workflow_criteria)
                        if condition.owner: assignee = condition.owner
                    except Brand.DoesNotExist:
                        pass

            if assignee is None:
                if step_def.approver_type == WorkflowStepDefinition.ApproverType.REQUESTOR:
                    assignee = requester
                elif step_def.approver_type == WorkflowStepDefinition.ApproverType.USER:
                    assignee = step_def.user_required
                elif step_def.approver_type == WorkflowStepDefinition.ApproverType.FINANCE_DEPT_HEAD:
                    fin_dept = Department.objects.filter(Q(code='DEPT_FIN') | Q(name__icontains='Finance')).first()
                    if fin_dept and fin_dept.dept_head:
                        assignee = fin_dept.dept_head
                    else:
                        assignee = User.objects.filter(Q(org_positions__department__name__icontains='Finance') | Q(user_roles__role__code__icontains='FINANCE'), is_active=True, is_approver=True).distinct().first()
                elif step_def.approver_type == WorkflowStepDefinition.ApproverType.TARGET_DEPT_ROLE:
                    effective_target_dept = override_target_dept or step_def.target_department
                    if effective_target_dept and step_def.role_required:
                        assignee = User.objects.filter(
                            org_positions__department=effective_target_dept,
                            user_roles__role=step_def.role_required,
                            is_active=True,
                            is_approver=True
                        ).distinct().first()
                else:
                    assignee_qs = User.objects.filter(user_roles__role=step_def.role_required, is_active=True, is_approver=True)
                    if division_id: assignee_qs = assignee_qs.filter(division=division_id)
                    assignee = assignee_qs.first()

            step_status = ApprovalStep.StepStatus.PENDING
            if step_def.conditions:
                if not WorkflowEngine._evaluate_conditions(payload, step_def.conditions):
                    step_status = ApprovalStep.StepStatus.ADDITIONAL

            if current_step_order == 1 and step_status == ApprovalStep.StepStatus.PENDING:
                step_status = ApprovalStep.StepStatus.WAITING

            if step_status != ApprovalStep.StepStatus.ADDITIONAL:
                step_target_dept = (
                    (override_target_dept or step_def.target_department)
                    if step_def.approver_type == WorkflowStepDefinition.ApproverType.TARGET_DEPT_ROLE
                    else step_def.target_department
                )
                ApprovalStep.objects.create(
                    request=approval_request,
                    step_order=current_step_order,
                    name=step_def.name,
                    approver_type=step_def.approver_type,
                    assigned_to=assignee,
                    role_required=step_def.role_required,
                    user_required=assignee if step_def.approver_type == WorkflowStepDefinition.ApproverType.REQUESTOR else step_def.user_required,
                    target_department=step_target_dept,
                    required_inputs=step_def.required_inputs,
                    allow_adhoc=step_def.allow_adhoc,
                    adhoc_user=step_def.adhoc_user if step_def.allow_adhoc else None,
                    status=step_status,
                )
                current_step_order += 1

        # Transition to IN_PROGRESS since first step is activated
        # But wait, what if the first step was skipped?
        first_active_step = approval_request.steps.filter(
            status=ApprovalStep.StepStatus.WAITING
        ).first()

        if not first_active_step:
            # If no steps are waiting, it might mean everything was skipped or first step skipped
            # Let's use the new activation logic to find the real first step
            approval_request.current_step = 0 # Start from before the first step
            WorkflowEngine._activate_next_step(approval_request)
        else:
            approval_request.status = ApprovalRequest.Status.IN_PROGRESS
            approval_request.save(update_fields=['status', 'updated_at'])

        # Create watchers if provided
        if watcher_ids:
            for user_id in watcher_ids:
                try:
                    watcher_user = User.objects.get(id=user_id)
                    RequestWatcher.objects.get_or_create(
                        request=approval_request,
                        user=watcher_user,
                        defaults={'created_by': requester}
                    )
                except User.DoesNotExist:
                    continue

        # Create audit log
        AuditLog.objects.create(
            request=approval_request,
            actor=requester,
            action=AuditLog.Action.SUBMITTED,
            details=f"Request submitted: {title}",
            ip_address=ip_address,
            payload_snapshot=payload,
        )

        # Send email to the first approver (step 1 is already WAITING at this point)
        first_waiting_step = approval_request.steps.filter(
            status=ApprovalStep.StepStatus.WAITING
        ).order_by('step_order').first()
        if first_waiting_step:
            _captured_step = first_waiting_step
            transaction.on_commit(lambda: email_service.send_step_notification(_captured_step))

        return approval_request

    @staticmethod
    def send_eorder_info_cc_notification(payload, user=None):
        """
        Send eOrder Information CC email notification for a given reference_id.
        """
        return transaction.on_commit(lambda: email_service.send_eorder_info_cc_notification(payload, user=user))
        


    @staticmethod
    def _is_user_authorized_for_step(approver, current_step, approval_request):
        """Check if an approver is authorized to take action on the given step."""
        if approver.is_superuser:
            return True
        if current_step.assigned_to is not None:
            return current_step.assigned_to == approver
        if current_step.user_required is not None:
            return current_step.user_required == approver
        if current_step.approver_type == WorkflowStepDefinition.ApproverType.REQUESTOR:
            if approval_request.requester == approver:
                return True
        elif current_step.approver_type == WorkflowStepDefinition.ApproverType.REQ_DEPT_HEAD:
            req_dept = approval_request.requester.department
            dept_obj = Department.objects.filter(Q(name=req_dept) | Q(code=req_dept)).first()
            if dept_obj and approver in dept_obj.get_approvers():
                return True
            elif approver.department == req_dept and (approver.is_approver or approver.user_roles.filter(role__code__in=['MGR', 'DEPT_HEAD']).exists()):
                return True
            elif approver.headed_departments.filter(Q(code=req_dept) | Q(name=req_dept)).exists():
                return True
        elif current_step.approver_type == WorkflowStepDefinition.ApproverType.FINANCE_DEPT_HEAD:
            if 'finance' in (approver.department or '').lower() or approver.user_roles.filter(role__code__icontains='FINANCE').exists():
                return True
        elif current_step.approver_type == WorkflowStepDefinition.ApproverType.PURCH_DEPT_HEAD:
            purch_dept = current_step.target_department or Department.objects.filter(
                Q(code__in=['DEPT_PURCHASING', 'PURCHASING', 'PROC', 'PURCH']) |
                Q(name__icontains='Purchasing') |
                Q(name__icontains='Procurement')
            ).first()
            app_org = OrganizationStructure.objects.filter(user=approver).first()
            app_dept_name = app_org.department.name if app_org and app_org.department else ''
            if (purch_dept and app_org and app_org.department_id == purch_dept.id) or \
               'purchasing' in app_dept_name.lower() or 'procurement' in app_dept_name.lower() or \
               approver.user_roles.filter(Q(role__code__icontains='PURCHASING') | Q(role__code__icontains='PROCUREMENT')).exists():
                return True
        elif current_step.approver_type == WorkflowStepDefinition.ApproverType.TARGET_DEPT_ROLE:
            target_dept = current_step.target_department
            if target_dept:
                approver_dept_ids = approver.get_department_ids() if hasattr(approver, 'get_department_ids') else []
                if (
                    target_dept.id in approver_dept_ids or
                    OrganizationStructure.objects.filter(user=approver, department=target_dept).exists() or
                    approver.department_ref == target_dept or
                    (approver.department and (
                        approver.department.strip().lower() == target_dept.name.strip().lower() or
                        approver.department.strip().lower() == (target_dept.code or '').strip().lower()
                    )) or
                    approver.user_roles.filter(
                        Q(dept__iexact=target_dept.name) | Q(dept__iexact=target_dept.code)
                    ).exists()
                ):
                    return True
        elif current_step.role_required:
            if approver.user_roles.filter(role=current_step.role_required).exists():
                if not approval_request.division or approver.division == approval_request.division:
                    return True
                else:
                    raise ValidationError(f"You are not authorized to approve requests for division '{approval_request.division}'.")

        return False

    @staticmethod
    @transaction.atomic
    def acquire_step_lock(request_id, user, ttl_seconds=120):
        """
        Acquire or renew a short-lived lease lock (default 120s) on the active WAITING step
        so other team members (e.g. Purchasing Team) know who is currently viewing/processing it.

        Returns:
            tuple(bool, ApprovalStep | None): (acquired_by_user, active_step)
        """
        try:
            approval_request = ApprovalRequest.objects.select_for_update().get(id=request_id)
        except ApprovalRequest.DoesNotExist:
            raise ValidationError(f"Approval request {request_id} not found.")

        if approval_request.status != ApprovalRequest.Status.IN_PROGRESS:
            return False, None

        current_step = ApprovalStep.objects.select_for_update().select_related('locked_by').filter(
            request=approval_request,
            step_order=approval_request.current_step,
            status=ApprovalStep.StepStatus.WAITING,
        ).first()
        if not current_step:
            return False, None

        if not WorkflowEngine._is_user_authorized_for_step(user, current_step, approval_request):
            return False, current_step

        now = timezone.now()
        if current_step.is_locked_by_other(user, now=now):
            return False, current_step

        if current_step.locked_by_id != user.id or not current_step.is_actively_locked(now=now):
            current_step.locked_by = user
            current_step.locked_at = now
        current_step.lock_expires_at = now + timedelta(seconds=ttl_seconds)
        current_step.save(update_fields=['locked_by', 'locked_at', 'lock_expires_at'])
        return True, current_step

    @staticmethod
    @transaction.atomic
    def release_step_lock(request_id, user):
        """
        Release the lease lock on the active WAITING step if held by `user`.
        """
        try:
            approval_request = ApprovalRequest.objects.select_for_update().get(id=request_id)
        except ApprovalRequest.DoesNotExist:
            return None

        current_step = ApprovalStep.objects.select_for_update().select_related('locked_by').filter(
            request=approval_request,
            step_order=approval_request.current_step,
            status=ApprovalStep.StepStatus.WAITING,
        ).first()
        if current_step and current_step.locked_by_id == user.id:
            current_step.locked_by = None
            current_step.locked_at = None
            current_step.lock_expires_at = None
            current_step.save(update_fields=['locked_by', 'locked_at', 'lock_expires_at'])
        return current_step

    @staticmethod
    @transaction.atomic
    def approve_step(request_id, approver, comments='', ip_address=None, dlvdate=None, step_data=None):
        """
        Approve the current step of an approval request.
        If this is the final step, the entire request is marked as APPROVED.
        Otherwise, advances to the next step.

        Args:
            request_id (int): ID of the ApprovalRequest.
            approver (User): User performing the approval.
            comments (str): Optional approval comments.
            ip_address (str): IP address of the approver.
            dlvdate (str): Optional delivery date provided during approval.
            step_data (dict): Optional metadata entered by approver (e.g., PO Number & Quotation).

        Returns:
            ApprovalRequest: The updated approval request.

        Raises:
            ValidationError: If request not found, wrong state, or user not authorized.
        """
        try:
            approval_request = ApprovalRequest.objects.select_for_update().get(id=request_id)
        except ApprovalRequest.DoesNotExist:
            raise ValidationError(f"Approval request {request_id} not found.")

        if approval_request.status != ApprovalRequest.Status.IN_PROGRESS:
            raise ValidationError(
                f"Cannot approve: request is in '{approval_request.status}' state."
            )

        # Get the current active step
        try:
            current_step = ApprovalStep.objects.select_related('locked_by').get(
                request=approval_request,
                step_order=approval_request.current_step,
                status=ApprovalStep.StepStatus.WAITING,
            )
        except ApprovalStep.DoesNotExist:
            raise ValidationError("No active step found for this request.")

        # Verify the approver is authorized
        if not WorkflowEngine._is_user_authorized_for_step(approver, current_step, approval_request):
            raise ValidationError("You are not authorized to approve this step.")

        # Verify step is not actively locked by another user
        if current_step.is_locked_by_other(approver):
            locker_name = (
                (current_step.locked_by.get_full_name() or current_step.locked_by.username)
                if current_step.locked_by else "another user"
            )
            raise ValidationError(
                f"This request is currently being opened/processed by {locker_name}. Please wait until completed."
            )

        # Validate required_inputs if defined for this step
        next_step_mode = (step_data or {}).get('next_step_mode')
        if current_step.required_inputs:
            step_data = step_data or {}
            missing_fields = []
            for field in current_step.required_inputs:
                field_key = field.get('key') if isinstance(field, dict) else field
                if not step_data.get(field_key):
                    field_label = field.get('label', field_key) if isinstance(field, dict) else field_key
                    missing_fields.append(str(field_label))
                if field_key in ('approval_quotation', 'selected_quotation') and (not comments or not comments.strip()):
                    missing_fields.append('Remark')
            if missing_fields:
                raise ValidationError(f"The following required fields must be filled before approval: {', '.join(missing_fields)}")

        acted_step = current_step

        step_data = dict(step_data) if step_data else {}
        use_adhoc = step_data.pop('use_adhoc', False)
        adhoc_approver_id = step_data.pop('adhoc_approver_id', None)
        adhoc_step_name = step_data.pop('adhoc_step_name', None)
        adhoc_notes = step_data.pop('adhoc_notes', None)

        adhoc_user = None
        if use_adhoc or adhoc_approver_id:
            if not current_step.allow_adhoc or current_step.is_adhoc:
                raise ValidationError("This step does not allow adding an Ad-Hoc Approver.")
            adhoc_user = current_step.adhoc_user
            if not adhoc_user:
                step_def_adhoc = approval_request.workflow.steps.filter(
                    allow_adhoc=True, adhoc_user__isnull=False
                ).select_related('adhoc_user').first()
                if step_def_adhoc:
                    adhoc_user = step_def_adhoc.adhoc_user
            if not adhoc_user:
                raise ValidationError("Ad-Hoc Approver user has not been configured in the Workflow Admin.")
            if not adhoc_user.is_active:
                raise ValidationError("The Ad-Hoc Approver configured in Workflow Admin is inactive.")

        if dlvdate or step_data:
            if not isinstance(approval_request.payload, dict):
                approval_request.payload = {}
            if dlvdate:
                approval_request.payload['dlvdate'] = dlvdate
            if step_data:
                approval_request.payload.update(step_data)
            approval_request.save(update_fields=['payload', 'updated_at'])

        # Approve the current step
        current_step.status = ApprovalStep.StepStatus.APPROVED
        current_step.assigned_to = approver
        current_step.comments = comments
        if step_data:
            current_step.step_data = step_data
        current_step.acted_at = timezone.now()
        current_step.locked_by = None
        current_step.locked_at = None
        current_step.lock_expires_at = None
        current_step.save()

        # Create audit log for approval
        AuditLog.objects.create(
            request=approval_request,
            step=current_step,
            actor=approver,
            action=AuditLog.Action.APPROVED,
            details=f"Step {current_step.step_order} ({current_step.name}) approved. {comments}".strip(),
            ip_address=ip_address,
            payload_snapshot=approval_request.payload,
        )

        # Optional 1-level Ad-Hoc step insertion
        if adhoc_user:
            adhoc_step = WorkflowEngine._insert_adhoc_step(
                approval_request=approval_request,
                after_step=current_step,
                adhoc_user=adhoc_user,
                created_by=approver,
                step_name=adhoc_step_name,
                notes=adhoc_notes or '',
            )
            AuditLog.objects.create(
                request=approval_request,
                step=adhoc_step,
                actor=approver,
                action=AuditLog.Action.ADHOC_ADDED,
                details=(
                    f"Ad-Hoc Approval ({adhoc_step.name}) added at Step {adhoc_step.step_order} "
                    f"for {adhoc_user.get_full_name() or adhoc_user.username}."
                    f"{f' Notes: {adhoc_notes}' if adhoc_notes else ''}"
                ),
                ip_address=ip_address,
                payload_snapshot=approval_request.payload,
            )

        # Pin subsequent Purchasing TARGET_DEPT_ROLE steps on workflow 10 to the quotation uploader
        if approval_request.workflow_id == 10:
            current_req_keys = {
                (i.get('key') if isinstance(i, dict) else i)
                for i in (current_step.required_inputs or [])
            }
            if 'quotation' in current_req_keys or bool(step_data.get('quotation')):
                later_purch_steps = ApprovalStep.objects.filter(
                    request=approval_request,
                    step_order__gt=current_step.step_order,
                    approver_type=WorkflowStepDefinition.ApproverType.TARGET_DEPT_ROLE,
                )
                if current_step.target_department_id:
                    later_purch_steps = later_purch_steps.filter(
                        target_department_id=current_step.target_department_id
                    )
                later_purch_steps.update(
                    approver_type=WorkflowStepDefinition.ApproverType.USER,
                    assigned_to=approver,
                    user_required=approver,
                )

        # Handle next_step_mode routing (e.g. Purchasing Approval skips Quotation Approval 1 & 2)
        if next_step_mode == 'PURCHASING_APPROVAL' and approval_request.workflow_id != 11:
            purch_head_step = ApprovalStep.objects.filter(
                request=approval_request,
                step_order__gt=current_step.step_order,
                approver_type=WorkflowStepDefinition.ApproverType.PURCH_DEPT_HEAD,
            ).order_by('step_order').first()

            if purch_head_step:
                steps_to_skip = ApprovalStep.objects.filter(
                    request=approval_request,
                    step_order__gt=current_step.step_order,
                    step_order__lt=purch_head_step.step_order,
                ).exclude(status=ApprovalStep.StepStatus.SKIPPED)
            else:
                candidate_steps = ApprovalStep.objects.filter(
                    request=approval_request,
                    step_order__gt=current_step.step_order,
                ).exclude(status=ApprovalStep.StepStatus.SKIPPED)
                skip_ids = []
                for cand in candidate_steps:
                    req_keys = {
                        (i.get('key') if isinstance(i, dict) else i)
                        for i in (cand.required_inputs or [])
                    }
                    if (
                        cand.approver_type == WorkflowStepDefinition.ApproverType.REQ_DEPT_HEAD
                        or bool(req_keys & {'approval_quotation', 'selected_quotation', 'quotation_selection'})
                    ):
                        skip_ids.append(cand.id)
                steps_to_skip = ApprovalStep.objects.filter(id__in=skip_ids)

            skipped_names = list(steps_to_skip.values_list('name', flat=True))
            if skipped_names:
                steps_to_skip.update(status=ApprovalStep.StepStatus.SKIPPED)
                AuditLog.objects.create(
                    request=approval_request,
                    step=acted_step,
                    actor=approver,
                    action=AuditLog.Action.APPROVED,
                    details=f"Next step set to Purchasing Approval; skipped: {', '.join(skipped_names)}.",
                    ip_address=ip_address,
                    payload_snapshot=approval_request.payload,
                )

        # Activate the next step using the new helper
        WorkflowEngine._activate_next_step(approval_request)

        # Notify external system after commit
        _captured_dlvdate = dlvdate
        _captured_step = acted_step
        transaction.on_commit(lambda: WorkflowEngine.notify_external_system(
            approval_request, dlvdate=_captured_dlvdate, acted_step=_captured_step, approver=approver
        ))

        return approval_request

    @staticmethod
    @transaction.atomic
    def reject_step(request_id, approver, comments='', ip_address=None):
        """
        Reject the current step of an approval request.
        This sets the entire request to REJECTED status.

        Args:
            request_id (int): ID of the ApprovalRequest.
            approver (User): User performing the rejection.
            comments (str): Rejection reason (recommended).
            ip_address (str): IP address of the approver.

        Returns:
            ApprovalRequest: The updated approval request.

        Raises:
            ValidationError: If request not found, wrong state, or user not authorized.
        """
        try:
            approval_request = ApprovalRequest.objects.select_for_update().get(id=request_id)
        except ApprovalRequest.DoesNotExist:
            raise ValidationError(f"Approval request {request_id} not found.")

        if approval_request.status != ApprovalRequest.Status.IN_PROGRESS:
            raise ValidationError(
                f"Cannot reject: request is in '{approval_request.status}' state."
            )

        if not comments or not str(comments).strip():
            raise ValidationError("Rejection reason / remark is required.")

        # Get the current active step
        try:
            current_step = ApprovalStep.objects.select_related('locked_by').get(
                request=approval_request,
                step_order=approval_request.current_step,
                status=ApprovalStep.StepStatus.WAITING,
            )
        except ApprovalStep.DoesNotExist:
            raise ValidationError("No active step found for this request.")

        # Verify the approver is authorized
        if not WorkflowEngine._is_user_authorized_for_step(approver, current_step, approval_request):
            raise ValidationError("You are not authorized to reject this step.")

        if current_step.is_locked_by_other(approver):
            locker_name = (
                (current_step.locked_by.get_full_name() or current_step.locked_by.username)
                if current_step.locked_by else "another user"
            )
            raise ValidationError(
                f"This request is currently being opened/processed by {locker_name}. Please wait until completed."
            )

        # Reject the step
        current_step.status = ApprovalStep.StepStatus.REJECTED
        current_step.assigned_to = approver
        current_step.comments = comments
        current_step.acted_at = timezone.now()
        current_step.locked_by = None
        current_step.locked_at = None
        current_step.lock_expires_at = None
        current_step.save()

        # Reject the entire request
        if not can_transition(approval_request.status, ApprovalRequest.Status.REJECTED):
            raise ValidationError("Invalid state transition to REJECTED.")
        approval_request.status = ApprovalRequest.Status.REJECTED
        approval_request.save(update_fields=['status', 'updated_at'])

        # Reject all subsequent steps that are not already acted upon
        ApprovalStep.objects.filter(
            request=approval_request,
            step_order__gt=current_step.step_order
        ).exclude(
            status__in=[ApprovalStep.StepStatus.APPROVED, ApprovalStep.StepStatus.SKIPPED]
        ).update(status=ApprovalStep.StepStatus.SKIPPED)

        # Create audit log
        AuditLog.objects.create(
            request=approval_request,
            step=current_step,
            actor=approver,
            action=AuditLog.Action.REJECTED,
            details=f"Step {current_step.step_order} ({current_step.name}) rejected. Reason: {comments}".strip(),
            ip_address=ip_address,
            payload_snapshot=approval_request.payload,
        )

        # Notify external system after commit
        _captured_step = current_step
        _captured_approver = approver
        transaction.on_commit(lambda: WorkflowEngine.notify_external_system(
            approval_request, acted_step=_captured_step, approver=_captured_approver
        ))

        # Notify requester about rejection via email
        _captured_req = approval_request
        _captured_step = current_step
        transaction.on_commit(lambda: email_service.send_rejected_notification(_captured_req, _captured_step))

        return approval_request

    @staticmethod
    @transaction.atomic
    def delegate_step(request_id, current_user, new_assignee, comments='', ip_address=None):
        """
        Redirect/reassign the current active approval step to another user.
        Restricted to Admin (superuser) only.

        Args:
            request_id (int): ID of the ApprovalRequest.
            current_user (User): Admin user performing the redirect.
            new_assignee (User): User to whom the active step is redirected.
            comments (str): Reason for redirecting the approval step.
            ip_address (str): IP address.

        Returns:
            ApprovalRequest: The updated approval request.
        """
        if not current_user.is_superuser:
            raise ValidationError("Only admin users are authorized to redirect approval steps.")

        try:
            approval_request = ApprovalRequest.objects.select_for_update().get(id=request_id)
        except ApprovalRequest.DoesNotExist:
            raise ValidationError(f"Approval request {request_id} not found.")

        if approval_request.status != ApprovalRequest.Status.IN_PROGRESS:
            raise ValidationError(
                f"Cannot redirect: request is in '{approval_request.status}' state."
            )

        # Get the current active step
        try:
            current_step = ApprovalStep.objects.select_related(
                'assigned_to', 'user_required', 'target_department', 'role_required'
            ).get(
                request=approval_request,
                step_order=approval_request.current_step,
                status=ApprovalStep.StepStatus.WAITING,
            )
        except ApprovalStep.DoesNotExist:
            raise ValidationError("No active step found for this request.")

        if not new_assignee.is_active:
            raise ValidationError(f"User '{new_assignee.username}' is not active.")

        if current_step.assigned_to_id == new_assignee.id:
            raise ValidationError("Selected user is already the current approver for this step.")

        if current_step.assigned_to:
            old_assignee_label = current_step.assigned_to.get_full_name() or current_step.assigned_to.username
        elif current_step.user_required:
            old_assignee_label = current_step.user_required.get_full_name() or current_step.user_required.username
        elif current_step.target_department:
            old_assignee_label = f"{current_step.target_department.name} Team"
        elif current_step.role_required:
            old_assignee_label = f"Role {current_step.role_required.name}"
        else:
            old_assignee_label = "Unassigned"

        new_assignee_label = new_assignee.get_full_name() or new_assignee.username

        current_step.assigned_to = new_assignee
        current_step.user_required = new_assignee
        current_step.locked_by = None
        current_step.locked_at = None
        current_step.lock_expires_at = None
        current_step.save(update_fields=[
            'assigned_to', 'user_required', 'locked_by', 'locked_at', 'lock_expires_at'
        ])

        reason_str = f" Reason: {comments.strip()}" if comments and comments.strip() else ""
        AuditLog.objects.create(
            request=approval_request,
            step=current_step,
            actor=current_user,
            action=AuditLog.Action.REASSIGNED,
            details=(
                f"Step {current_step.step_order} ({current_step.name}) redirected from "
                f"{old_assignee_label} to {new_assignee_label}.{reason_str}"
            ).strip(),
            ip_address=ip_address,
            payload_snapshot=approval_request.payload,
        )

        _captured_step = current_step
        transaction.on_commit(lambda: email_service.send_step_notification(_captured_step))

        return approval_request

    @staticmethod
    @transaction.atomic
    def revise_step(request_id, approver, comments='', ip_address=None):
        """
        Revise the workflow from the current active step back to the upload quotation step.
        Applicable when a request is IN_PROGRESS and current step is after the quotation upload step
        (e.g., Approval 1, Approval 2, or Purchasing Team).
        Steps between quotation upload and current step are reset to PENDING.
        Target quotation upload step is set to WAITING.
        Activity log (AuditLog) records the revision.

        Args:
            request_id (int): ID of the ApprovalRequest.
            approver (User): User requesting the revision (must be authorized for current step).
            comments (str): Reason for revision (required).
            ip_address (str): IP address.

        Returns:
            ApprovalRequest: The updated approval request.
        """
        try:
            approval_request = ApprovalRequest.objects.select_for_update().get(id=request_id)
        except ApprovalRequest.DoesNotExist:
            raise ValidationError(f"Approval request {request_id} not found.")

        if approval_request.status != ApprovalRequest.Status.IN_PROGRESS:
            raise ValidationError(
                f"Cannot revise: request is in '{approval_request.status}' state."
            )

        try:
            current_step = ApprovalStep.objects.select_related('locked_by').get(
                request=approval_request,
                step_order=approval_request.current_step,
                status=ApprovalStep.StepStatus.WAITING,
            )
        except ApprovalStep.DoesNotExist:
            raise ValidationError("No active step found for this request.")

        if not WorkflowEngine._is_user_authorized_for_step(approver, current_step, approval_request):
            raise ValidationError("You are not authorized to revise this step.")

        if current_step.is_locked_by_other(approver):
            locker_name = (
                (current_step.locked_by.get_full_name() or current_step.locked_by.username)
                if current_step.locked_by else "another user"
            )
            raise ValidationError(
                f"This request is currently being opened/processed by {locker_name}. Please wait until completed."
            )

        if not comments or not comments.strip():
            raise ValidationError("Revision reason is required.")

        current_step.locked_by = None
        current_step.locked_at = None
        current_step.lock_expires_at = None
        current_step.save(update_fields=['locked_by', 'locked_at', 'lock_expires_at'])

        # Find preceding quotation upload step (required_inputs contains 'quotation')
        quotation_step = None
        for prev_step in approval_request.steps.filter(step_order__lt=current_step.step_order).order_by('-step_order'):
            req_inputs = prev_step.required_inputs or []
            keys = [(k.get('key') if isinstance(k, dict) else k) for k in req_inputs]
            if 'quotation' in keys:
                quotation_step = prev_step
                break

        if quotation_step:
            # === ALUR A: Revisi Quotation (Setelah Upload Quotation) ===
            rev_step_order = current_step.step_order
            rev_step_name = current_step.name
            audit_step_ref = None if current_step.is_adhoc else current_step

            # Record comments on current step before resetting
            current_step.comments = comments.strip()
            current_step.save(update_fields=['comments'])

            # Reset intermediate and current steps back to PENDING
            steps_to_reset = approval_request.steps.filter(
                step_order__gt=quotation_step.step_order,
                step_order__lte=current_step.step_order,
                is_adhoc=False,
            )
            for s in steps_to_reset:
                s.status = ApprovalStep.StepStatus.PENDING
                s.acted_at = None
                if s.step_data and isinstance(s.step_data, dict):
                    s.step_data.pop('approval_quotation', None)
                    s.save(update_fields=['status', 'acted_at', 'step_data'])
                else:
                    s.save(update_fields=['status', 'acted_at'])

            # Ensure all subsequent steps remain PENDING
            approval_request.steps.filter(
                step_order__gt=current_step.step_order,
                is_adhoc=False,
            ).exclude(
                status=ApprovalStep.StepStatus.SKIPPED
            ).update(
                status=ApprovalStep.StepStatus.PENDING,
                acted_at=None
            )

            # Remove any dynamically added ad-hoc steps and re-index remaining steps
            WorkflowEngine._remove_adhoc_steps(approval_request)
            quotation_step.refresh_from_db()

            # Set quotation upload step to WAITING
            quotation_step.status = ApprovalStep.StepStatus.WAITING
            quotation_step.acted_at = None
            quotation_step.save(update_fields=['status', 'acted_at'])

            # Update approval_request current_step and payload
            approval_request.current_step = quotation_step.step_order
            if isinstance(approval_request.payload, dict) and 'approval_quotation' in approval_request.payload:
                approval_request.payload.pop('approval_quotation', None)
                approval_request.save(update_fields=['current_step', 'payload', 'updated_at'])
            else:
                approval_request.save(update_fields=['current_step', 'updated_at'])

            # Create AuditLog entry
            log_details = f"Step {rev_step_order} ({rev_step_name}) revised by {approver.get_full_name() or approver.username} back to Step {quotation_step.step_order} ({quotation_step.name}). Reason: {comments.strip()}"
            AuditLog.objects.create(
                request=approval_request,
                step=audit_step_ref,
                actor=approver,
                action=AuditLog.Action.REVISED,
                details=log_details,
                ip_address=ip_address,
                payload_snapshot=approval_request.payload,
            )

            # Notify external system and email
            _captured_current_step = audit_step_ref or quotation_step
            _captured_target_step = quotation_step
            _captured_approver = approver
            transaction.on_commit(lambda: WorkflowEngine.notify_external_system(
                approval_request, acted_step=_captured_current_step, approver=_captured_approver
            ))
            transaction.on_commit(lambda: email_service.send_step_notification(_captured_target_step))

            return approval_request

        else:
            # === ALUR B: Revisi PR Form (Sebelum / Pada Saat Upload Quotation) ===
            rev_step_order = current_step.step_order
            rev_step_name = current_step.name
            audit_step_ref = None if current_step.is_adhoc else current_step

            current_step.comments = comments.strip()
            current_step.save(update_fields=['comments'])

            # Find linked PRNonTrade
            pr = None
            if hasattr(approval_request, 'pr_non_trade_headers'):
                pr = approval_request.pr_non_trade_headers.first()
            if not pr and approval_request.reference_id:
                from core.models import PRNonTrade
                pr = PRNonTrade.objects.filter(transaction_id=approval_request.reference_id).first()

            if pr:
                pr.status = 'REVISE'
                pr.save(update_fields=['status', 'updated_at'])

            # Remove any dynamically added ad-hoc steps and re-index remaining steps
            WorkflowEngine._remove_adhoc_steps(approval_request)

            # Reset steps: all steps become PENDING
            for s in approval_request.steps.all().exclude(status=ApprovalStep.StepStatus.SKIPPED):
                s.status = ApprovalStep.StepStatus.PENDING
                s.acted_at = None
                if s.step_data and isinstance(s.step_data, dict):
                    s.step_data.pop('approval_quotation', None)
                    s.save(update_fields=['status', 'acted_at', 'step_data'])
                else:
                    s.save(update_fields=['status', 'acted_at'])

            # Set approval request status to REVISED, reset current_step to 1
            approval_request.status = ApprovalRequest.Status.REVISED
            approval_request.current_step = 1
            if isinstance(approval_request.payload, dict) and 'approval_quotation' in approval_request.payload:
                approval_request.payload.pop('approval_quotation', None)
                approval_request.save(update_fields=['status', 'current_step', 'payload', 'updated_at'])
            else:
                approval_request.save(update_fields=['status', 'current_step', 'updated_at'])

            # Create AuditLog entry
            requester_name = approval_request.requester.get_full_name() or approval_request.requester.username
            log_details = (
                f"Step {rev_step_order} ({rev_step_name}) revised by "
                f"{approver.get_full_name() or approver.username}. Reason: {comments.strip()}. "
                f"PR Form status changed to REVISE to be re-edited by requester ({requester_name})."
            )
            AuditLog.objects.create(
                request=approval_request,
                step=audit_step_ref,
                actor=approver,
                action=AuditLog.Action.REVISED,
                details=log_details,
                ip_address=ip_address,
                payload_snapshot=approval_request.payload,
            )

            # Send email notification to requester
            _captured_current_step = current_step
            _captured_approver = approver
            _captured_comments = comments.strip()
            transaction.on_commit(lambda: WorkflowEngine.notify_external_system(
                approval_request, acted_step=_captured_current_step, approver=_captured_approver
            ))
            transaction.on_commit(lambda: email_service.send_revised_to_requester_notification(
                approval_request, _captured_current_step, revisor=_captured_approver, comments=_captured_comments
            ))

            return approval_request

    @staticmethod
    @transaction.atomic
    def revise_request(request_id, requester, updated_payload=None, ip_address=None):
        """
        Allow the requester to revise a rejected request and resubmit.
        Resets the workflow to step 1 with PENDING status.

        Args:
            request_id (int): ID of the ApprovalRequest.
            requester (User): User revising (must be the original requester).
            updated_payload (dict): Optional updated payload.
            ip_address (str): IP address.

        Returns:
            ApprovalRequest: The revised approval request.

        Raises:
            ValidationError: If request not REJECTED or user not the original requester.
        """
        try:
            approval_request = ApprovalRequest.objects.select_for_update().get(id=request_id)
        except ApprovalRequest.DoesNotExist:
            raise ValidationError(f"Approval request {request_id} not found.")

        if approval_request.status not in (ApprovalRequest.Status.REJECTED, ApprovalRequest.Status.REVISED):
            raise ValidationError("Only rejected or revised requests can be revised.")

        if approval_request.requester != requester:
            raise ValidationError("Only the original requester can revise this request.")

        # Update linked PRNonTrade status if exists
        if hasattr(approval_request, 'pr_non_trade_headers') and approval_request.pr_non_trade_headers.exists():
            approval_request.pr_non_trade_headers.update(status='SUBMITTED')
        elif approval_request.reference_id:
            from core.models import PRNonTrade
            PRNonTrade.objects.filter(transaction_id=approval_request.reference_id).update(status='SUBMITTED')

        # Update payload if provided
        if updated_payload:
            approval_request.payload = updated_payload

        # Transition: REJECTED → REVISED → PENDING
        approval_request.status = ApprovalRequest.Status.REVISED
        approval_request.save(update_fields=['status', 'payload', 'updated_at'])

        # Remove any dynamically added ad-hoc steps and re-index remaining steps
        WorkflowEngine._remove_adhoc_steps(approval_request)

        # Reset all steps and re-evaluate conditions
        step_definitions = {
            sd.step_order: sd for sd in approval_request.workflow.steps.all()
        }
        
        for step in approval_request.steps.all().order_by('step_order'):
            step.comments = ''
            step.acted_at = None
            
            step_def = step_definitions.get(step.step_order)
            if step_def and step_def.conditions:
                if not WorkflowEngine._evaluate_conditions(approval_request.payload, step_def.conditions):
                    step.status = ApprovalStep.StepStatus.SKIPPED
                else:
                    step.status = ApprovalStep.StepStatus.PENDING
            else:
                step.status = ApprovalStep.StepStatus.PENDING
            step.save()

        # Reset request state and activate first non-skipped step
        approval_request.status = ApprovalRequest.Status.PENDING
        approval_request.current_step = 0
        approval_request.save(update_fields=['status', 'current_step', 'updated_at'])

        # This will set the first WAITING step and change request status to IN_PROGRESS (if not finished)
        is_finished = WorkflowEngine._activate_next_step(approval_request)
        if not is_finished:
            approval_request.status = ApprovalRequest.Status.IN_PROGRESS
            approval_request.save(update_fields=['status', 'updated_at'])

        # Audit log
        AuditLog.objects.create(
            request=approval_request,
            actor=requester,
            action=AuditLog.Action.REVISED,
            details="Request revised and resubmitted.",
            ip_address=ip_address,
            payload_snapshot=approval_request.payload,
        )

        return approval_request

    @staticmethod
    def cleanup_sit_data(user_id=None, username_or_email=None, remove_sit_role=False, reset_sequences=True, dry_run=False):
        """
        Purge SIT testing transactions (ApprovalRequest, ApprovalStep, AuditLog,
        RequestFeedback, RequestWatcher, PRNonTrade, PRNonTradeItem), recalculate
        PRNonTradeSequence running numbers from remaining production records, and
        optionally remove the SIT role from affected user(s) when transitioning to Go-Live.
        """
        from core.models import (
            PRNonTrade, PRNonTradeItem, PRNonTradeSequence,
            RequestFeedback, UserRole
        )

        target_users_qs = User.objects.none()
        if user_id is not None:
            target_users_qs = User.objects.filter(id=user_id)
            if not target_users_qs.exists():
                raise ValidationError(f"User with ID {user_id} not found.")
        elif username_or_email:
            val = str(username_or_email).strip()
            target_users_qs = User.objects.filter(Q(username__iexact=val) | Q(email__iexact=val))
            if not target_users_qs.exists():
                raise ValidationError(f"User '{val}' not found.")
        else:
            target_users_qs = User.objects.filter(
                Q(user_roles__role__code__iexact='SIT') | Q(user_roles__role_id__in=['SIT', 'sit'])
            ).distinct()

        target_user_ids = list(target_users_qs.values_list('id', flat=True))
        target_usernames = list(target_users_qs.values_list('username', flat=True))

        if user_id is not None or username_or_email:
            pr_qs = PRNonTrade.objects.filter(requestor_id__in=target_user_ids)
            pr_req_ids = list(pr_qs.exclude(approval_request_id__isnull=True).values_list('approval_request_id', flat=True))
            req_qs = ApprovalRequest.objects.filter(
                Q(requester_id__in=target_user_ids) | Q(id__in=pr_req_ids)
            )
            req_ids = list(req_qs.values_list('id', flat=True))
            pr_qs = PRNonTrade.objects.filter(
                Q(requestor_id__in=target_user_ids) | Q(approval_request_id__in=req_ids)
            )
        else:
            pr_qs = PRNonTrade.objects.filter(
                Q(is_test=True) | Q(requestor_id__in=target_user_ids)
            )
            pr_req_ids = list(pr_qs.exclude(approval_request_id__isnull=True).values_list('approval_request_id', flat=True))
            req_qs = ApprovalRequest.objects.filter(
                Q(is_test=True) | Q(requester_id__in=target_user_ids) | Q(id__in=pr_req_ids)
            )
            req_ids = list(req_qs.values_list('id', flat=True))
            pr_qs = PRNonTrade.objects.filter(
                Q(is_test=True) | Q(requestor_id__in=target_user_ids) | Q(approval_request_id__in=req_ids)
            )

        pr_ids = list(pr_qs.values_list('id', flat=True))

        summary = {
            'dry_run': dry_run,
            'affected_users': target_usernames,
            'approval_requests_deleted': len(req_ids),
            'approval_steps_deleted': ApprovalStep.objects.filter(request_id__in=req_ids).count(),
            'audit_logs_deleted': AuditLog.objects.filter(request_id__in=req_ids).count(),
            'pr_non_trade_deleted': len(pr_ids),
            'pr_non_trade_items_deleted': PRNonTradeItem.objects.filter(pr_non_trade_id__in=pr_ids).count(),
            'sit_roles_removed': 0,
            'sequences_reset': [],
        }

        if dry_run:
            if remove_sit_role and target_user_ids:
                summary['sit_roles_removed'] = UserRole.objects.filter(
                    user__id__in=target_user_ids
                ).filter(
                    Q(role__code__iexact='SIT') | Q(role_id__in=['SIT', 'sit'])
                ).count()
            return summary

        with transaction.atomic():
            if pr_ids:
                PRNonTradeItem.objects.filter(pr_non_trade_id__in=pr_ids).delete()
                PRNonTrade.objects.filter(id__in=pr_ids).delete()

            if req_ids:
                AuditLog.objects.filter(request_id__in=req_ids).delete()
                RequestFeedback.objects.filter(request_id__in=req_ids).delete()
                RequestWatcher.objects.filter(request_id__in=req_ids).delete()
                ApprovalStep.objects.filter(request_id__in=req_ids).delete()
                ApprovalRequest.objects.filter(id__in=req_ids).delete()

            if reset_sequences:
                for seq in PRNonTradeSequence.objects.select_for_update().all():
                    prefix = f"PR/{seq.code_name}/NT/{seq.year}/"
                    remaining_tx_ids = PRNonTrade.objects.filter(
                        transaction_id__istartswith=prefix
                    ).values_list('transaction_id', flat=True)
                    max_num = 0
                    for tx_id in remaining_tx_ids:
                        if not tx_id:
                            continue
                        tail = str(tx_id).rsplit('/', 1)[-1]
                        if tail.isdigit():
                            max_num = max(max_num, int(tail))
                    if seq.last_number != max_num:
                        old_num = seq.last_number
                        seq.last_number = max_num
                        seq.save(update_fields=['last_number'])
                        summary['sequences_reset'].append({
                            'code_name': seq.code_name,
                            'year': seq.year,
                            'old_last_number': old_num,
                            'new_last_number': max_num,
                        })

            if remove_sit_role and target_user_ids:
                deleted_roles_count, _ = UserRole.objects.filter(
                    user__id__in=target_user_ids
                ).filter(
                    Q(role__code__iexact='SIT') | Q(role_id__in=['SIT', 'sit'])
                ).delete()
                summary['sit_roles_removed'] = deleted_roles_count

        return summary
