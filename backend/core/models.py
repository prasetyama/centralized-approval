"""
Core Models - Django ORM
========================
Unified database schema for the Centralized Approval Workflow engine.
Includes all models: Module, Role, User, WorkflowDefinition, WorkflowStepDefinition,
ApprovalRequest, ApprovalStep, and AuditLog.
"""
from django.db import models, transaction
from django.contrib.auth.models import AbstractUser
from django.utils import timezone


class Division(models.Model):
    """
    Subdivisions or Brands.
    Used for contextual approval routing.
    """
    name = models.CharField(max_length=100, unique=True, help_text="Division or Brand name")
    code = models.CharField(max_length=50, unique=True, help_text="Unique code (e.g., 'BRAND_A', 'DIV_IT')")
    description = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'aw_division'
        verbose_name_plural = 'Divisions'
        ordering = ['name']

    def __str__(self):
        return f"{self.name} ({self.code})"


class Company(models.Model):
    """
    Company / Business Entity model for multi-company support.
    """
    name = models.CharField(max_length=150, unique=True, help_text="Company name (e.g., 'PT. Sinar Jaya', 'PT. Global Distribusi')")
    code = models.CharField(max_length=50, unique=True, help_text="Unique company code (e.g., 'PT_SJ', 'PT_GD')")
    description = models.TextField(blank=True, default='')
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'aw_company'
        ordering = ['name']

    def __str__(self):
        return f"{self.name} ({self.code})"


class Department(models.Model):
    """
    Department structure used for contextual and organizational approval routing.
    Configured with a 1 to 3 tier approval hierarchy (Approver 1, Approver 2, Approver 3).
    """
    name = models.CharField(max_length=100, unique=True, help_text="Department name (e.g., 'Finance', 'Marketing', 'Procurement')")
    code = models.CharField(max_length=50, unique=True, help_text="Unique code (e.g., 'DEPT_FIN', 'DEPT_MKT')")
    company = models.ForeignKey(
        Company,
        on_delete=models.CASCADE,
        related_name='departments',
        null=True,
        blank=True,
        help_text="Linked Company instance"
    )
    approver_1 = models.ForeignKey(
        'User',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='dept_approver_1',
        help_text="First level approver (e.g. Supervisor / Section Head)"
    )
    approver_2 = models.ForeignKey(
        'User',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='dept_approver_2',
        help_text="Second level approver (e.g. Department Head)"
    )
    approver_3 = models.ForeignKey(
        'User',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='dept_approver_3',
        help_text="Third level approver (e.g. Division Head / Director)"
    )
    dept_head = models.ForeignKey(
        'User',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='headed_departments',
        help_text="User designated as the Head of this Department (defaults to Approver 2 or 1)"
    )
    description = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'aw_department'
        ordering = ['name']

    def __str__(self):
        return f"{self.name} ({self.code})"

    def save(self, *args, **kwargs):
        if not self.dept_head and (self.approver_2 or self.approver_1):
            self.dept_head = self.approver_2 or self.approver_1
        super().save(*args, **kwargs)

    def get_approvers(self):
        """Returns ordered list of approvers [approver_1, approver_2, approver_3] excluding None."""
        approvers = []
        for app in [self.approver_1, self.approver_2, self.approver_3]:
            if app and app not in approvers:
                approvers.append(app)
        return approvers



class Role(models.Model):
    """
    User roles for approval routing.
    Examples: Manager, Director, VP, Finance_Head, HR_Head.
    """
    name = models.CharField(max_length=100, unique=True, help_text="Display name of the role")
    code = models.CharField(max_length=50, unique=True, help_text="Unique code identifier (e.g., 'MGR', 'DIR')")
    description = models.TextField(blank=True, default='', help_text="Optional description of this role")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'aw_role'
        ordering = ['name']

    def __str__(self):
        return f"{self.name} ({self.code})"


class User(AbstractUser):
    """
    Extended user model with role assignment and department.
    Extends Django's AbstractUser for compatibility with Django's auth system.
    """

    email = models.EmailField(unique=True)
    division = models.CharField(max_length=50, blank=True, default='')
    phone = models.CharField(max_length=20, blank=True, default='')
    is_approver = models.BooleanField(default=False, help_text="Whether this user can approve requests")
    primary_company = models.ForeignKey(
        Company,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='primary_users',
        help_text="Default/fallback company when user is not yet mapped in OrganizationStructure"
    )

    class Meta:
        db_table = 'aw_user'
        ordering = ['username']

    def __str__(self):
        return f"{self.get_full_name() or self.username}"

    @property
    def department(self):
        dept = self.department_ref
        return dept.name if dept else ''

    @property
    def department_id(self):
        dept = self.department_ref
        return dept.id if dept else None

    @property
    def department_ref(self):
        is_approver = not self.org_positions.exclude(
            department__code__icontains='DEPT_PURCHASING'
        ).exists()
        if is_approver:
            dept = Department.objects.filter(
                models.Q(approver_1=self) |
                models.Q(approver_2=self) |
                models.Q(approver_3=self) |
                models.Q(dept_head=self)
            ).first()
            if dept:
                return dept
            return Department.objects.filter(org_structures__user=self).first()
        org = self.org_positions.select_related('department').first()
        return org.department if org else None

    @property
    def company(self):
        comp = self.company_ref
        return comp.name if comp else ''

    @property
    def company_id(self):
        comp = self.company_ref
        return comp.id if comp else None

    @property
    def company_code(self):
        comp = self.company_ref
        return comp.code if comp else ''

    @property
    def company_ref(self):
        is_approver = not self.org_positions.exclude(
            department__code__icontains='DEPT_PURCHASING'
        ).exists()
        if is_approver:
            dept = Department.objects.filter(
                models.Q(approver_1=self) |
                models.Q(approver_2=self) |
                models.Q(approver_3=self) |
                models.Q(dept_head=self),
                company__isnull=False
            ).select_related('company').first()
            if dept and dept.company:
                return dept.company
        org = self.org_positions.select_related('company', 'department__company').first()
        if org:
            comp = org.company or (org.department.company if org.department else None)
            if comp:
                return comp
        dept = Department.objects.filter(
            models.Q(approver_1=self) |
            models.Q(approver_2=self) |
            models.Q(approver_3=self) |
            models.Q(dept_head=self),
            company__isnull=False
        ).select_related('company').first()
        if dept and dept.company:
            return dept.company
        return self.primary_company

    def get_company_ids(self):
        """Returns a list of company IDs associated with this user from aw_organization_structure, aw_department, and primary_company."""
        comp_ids = set()
        if self.primary_company_id:
            comp_ids.add(self.primary_company_id)
        for c_id, d_c_id in self.org_positions.values_list('company_id', 'department__company_id'):
            if c_id:
                comp_ids.add(c_id)
            if d_c_id:
                comp_ids.add(d_c_id)
        dept_comp_ids = Department.objects.filter(
            models.Q(approver_1=self) |
            models.Q(approver_2=self) |
            models.Q(approver_3=self) |
            models.Q(dept_head=self),
            company_id__isnull=False
        ).values_list('company_id', flat=True)
        comp_ids.update(dept_comp_ids)
        return list(comp_ids)

    def get_department_ids(self):
        """Returns a list of department IDs associated with this user."""
        dept_ids = set(self.org_positions.filter(department__isnull=False).values_list('department_id', flat=True))
        dept_names = set(self.user_roles.exclude(dept='').values_list('dept', flat=True))
        dept_prop = self.department
        if dept_prop:
            dept_names.add(dept_prop)
        if dept_names:
            extra_ids = Department.objects.filter(
                models.Q(name__in=dept_names) | models.Q(code__in=dept_names)
            ).values_list('id', flat=True)
            dept_ids.update(extra_ids)
        return list(dept_ids)


class OrganizationStructure(models.Model):
    """
    Master Organization Structure / Department Member Mapping.
    Maps employees (User) to Department (and optional Company/Position Title).
    """
    company = models.ForeignKey(
        Company,
        on_delete=models.CASCADE,
        related_name='org_structures',
        null=True,
        blank=True,
        help_text="Company this node belongs to"
    )
    user = models.ForeignKey(
        'User',
        on_delete=models.CASCADE,
        related_name='org_positions',
        help_text="Employee user"   
    )
    department = models.ForeignKey(
        Department,
        on_delete=models.CASCADE,
        related_name='org_structures',
        help_text="Department within the company"
    )
    position_title = models.CharField(max_length=150, blank=True, default='Staff / Requestor', help_text="e.g. Staff Marketing, Manager Marketing, Head of Department")
    level_order = models.PositiveIntegerField(default=1, help_text="Hierarchy level: 1=Staff, 2=Manager, 3=Dept Head, 4=Director")
    reports_to = models.ForeignKey(
        'User',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='direct_reports',
        help_text="Direct manager or department head to report to (optional)"
    )
    is_dept_head = models.BooleanField(default=False, help_text="True if this node is the Department Head")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'aw_organization_structure'
        unique_together = ['company', 'user', 'department']
        ordering = ['department', 'level_order']

    def __str__(self):
        comp = f"[{self.company.code}] " if self.company else ""
        return f"{comp}{self.user.username} - {self.position_title} ({self.department.name})"

    def save(self, *args, **kwargs):
        if not self.company_id and self.department and self.department.company_id:
            self.company = self.department.company
        super().save(*args, **kwargs)




class UserRole(models.Model):
    """
    Mapping users to roles.
    A user can have multiple roles in the approval system.
    """
    dept = models.CharField(max_length=50, default='')
    role = models.ForeignKey(
        Role,
        to_field='code',
        db_column='title',
        on_delete=models.CASCADE,
        related_name='role_users'
    )
    user = models.ForeignKey(
        User,
        to_field='email',
        db_column='email',
        on_delete=models.CASCADE,
        related_name='user_roles'
    )

    class Meta:
        db_table = 'user_title_matrix'
        unique_together = ['user', 'role']

    def __str__(self):
        try:
            role_name = self.role.name if self.role else self.role_id
        except Exception:
            role_name = getattr(self, 'role_id', 'Unknown')
        user_name = getattr(self, 'user', None)
        username = user_name.username if user_name else 'Unknown'
        return f"{username} -> {role_name}"


class Module(models.Model):
    """
    Registered source modules that can send approval requests.
    Examples: E-Order, Finance, HR.
    """
    name = models.CharField(max_length=100, unique=True, help_text="Module display name")
    code = models.CharField(max_length=50, unique=True, help_text="Unique code (e.g., 'EORDER', 'FINANCE', 'HR')")
    description = models.TextField(blank=True, default='')
    is_active = models.BooleanField(default=True)
    icon = models.CharField(max_length=50, blank=True, default='package', help_text="Lucide icon name")
    color = models.CharField(max_length=20, blank=True, default='#3B82F6', help_text="Display color hex")
    callback_url = models.URLField(max_length=500, blank=True, null=True, help_text="URL to notify when approval status changes")
    form_schema = models.JSONField(null=True, blank=True, help_text="Optional JSON schema for portal/dynamic forms")
    
    # Notification & Sync Strategies
    NOTIFICATION_STRATEGY_CHOICES = [
        ('WEBHOOK', 'Webhook (Direct Callback)'),
        ('DATABASE', 'Direct Database Update'),
        ('POLLING', 'Polling (None)'),
    ]
    notification_strategy = models.CharField(
        max_length=20,
        choices=NOTIFICATION_STRATEGY_CHOICES,
        default='WEBHOOK',
        help_text="Method to notify the external system"
    )

    # Database connection details (for DATABASE strategy)
    db_type = models.CharField(
        max_length=20,
        choices=[('postgresql', 'PostgreSQL'), ('mysql', 'MySQL'), ('mssql', 'MSSQL')],
        default='mysql',
        help_text="External database type"
    )
    db_host = models.CharField(max_length=255, blank=True, null=True)
    db_port = models.IntegerField(blank=True, null=True)
    db_name = models.CharField(max_length=255, blank=True, null=True)
    db_user = models.CharField(max_length=255, blank=True, null=True)
    db_password = models.CharField(max_length=255, blank=True, null=True)
    
    # Update target (for DATABASE strategy)
    db_table_name = models.CharField(max_length=255, blank=True, null=True, help_text="Table to update on approval")
    db_flag_column = models.CharField(max_length=255, blank=True, null=True, help_text="Column to update (e.g., status, release_flag)")
    db_reference_column = models.CharField(max_length=255, blank=True, null=True, help_text="Column to match reference_id (e.g., order_no)")
    
    status_mapping = models.JSONField(
        default=dict,
        blank=True,
        help_text="Optional mapping from internal status to external status (e.g., {'APPROVED': '6'})"
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'aw_module'
        ordering = ['name']

    def __str__(self):
        return f"{self.name} ({self.code})"


class ModuleVariable(models.Model):
    """
    Variables available for a module to be used in approval criteria.
    """
    class DataType(models.TextChoices):
        NUMBER = 'NUMBER', 'Number'
        STRING = 'STRING', 'String'
        BOOLEAN = 'BOOLEAN', 'Boolean'

    module = models.ForeignKey(
        Module,
        on_delete=models.CASCADE,
        related_name='variables'
    )
    name = models.CharField(max_length=100, help_text="Display name (e.g., 'Total Amount')")
    key_name = models.CharField(max_length=100, help_text="Key in JSON payload (e.g., 'total_amount')")
    data_type = models.CharField(
        max_length=20,
        choices=DataType.choices,
        default=DataType.STRING
    )
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'aw_module_variable'
        unique_together = ['module', 'key_name']
        ordering = ['module', 'name']

    def __str__(self):
        return f"{self.module.code} - {self.name} ({self.key_name})"


class WorkflowDefinition(models.Model):
    """
    Template defining the approval workflow for a module.
    Each module can have multiple workflow definitions (e.g., different for PO vs Invoice).
    """
    module = models.ForeignKey(
        Module,
        on_delete=models.CASCADE,
        related_name='workflows',
        help_text="Module this workflow belongs to"
    )
    name = models.CharField(max_length=200, help_text="Workflow name (e.g., 'Purchase Order Approval')")
    description = models.TextField(blank=True, default='')
    total_steps = models.PositiveIntegerField(default=1, help_text="Total number of approval steps")
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'aw_workflow_definition'
        ordering = ['module', 'name']
        indexes = [
            models.Index(fields=['module', 'is_active'], name='idx_wfdef_module_active'),
        ]

    def __str__(self):
        return f"{self.module.code} - {self.name}"


class WorkflowStepDefinition(models.Model):
    """
    Each step in a workflow template.
    Defines the order, name, and required role (or specific user) for approval at that step.
    """
    class ApproverType(models.TextChoices):
        ROLE = 'ROLE', 'Role-based'
        USER = 'USER', 'Specific User'
        REQ_DEPT_HEAD = 'REQ_DEPT_HEAD', 'Requestor Dept Head'
        FINANCE_DEPT_HEAD = 'FINANCE_DEPT_HEAD', 'Finance Dept Head / Team'
        PURCH_DEPT_HEAD = 'PURCH_DEPT_HEAD', 'Purchasing Approval'
        TARGET_DEPT_ROLE = 'TARGET_DEPT_ROLE', 'Target Dept Role'
        REQUESTOR = 'REQUESTOR', 'Requestor'

    workflow = models.ForeignKey(
        WorkflowDefinition,
        on_delete=models.CASCADE,
        related_name='steps',
        help_text="Parent workflow definition"
    )
    step_order = models.PositiveIntegerField(help_text="Step sequence number (1-based)")
    name = models.CharField(max_length=200, help_text="Step name (e.g., 'Manager Review')")
    
    approver_type = models.CharField(
        max_length=30,
        choices=ApproverType.choices,
        default=ApproverType.ROLE,
        help_text="Approver designation type"
    )
    
    target_department = models.ForeignKey(
        'Department',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='step_definitions',
        help_text="Target department for TARGET_DEPT_ROLE step"
    )

    role_required = models.ForeignKey(
        Role,
        on_delete=models.PROTECT,
        related_name='step_definitions',
        null=True,
        blank=True,
        help_text="Role required to approve this step (if type is ROLE)"
    )
    user_required = models.ForeignKey(
        User,
        on_delete=models.PROTECT,
        related_name='step_definitions',
        null=True,
        blank=True,
        help_text="Specific user required to approve this step (if type is USER)"
    )
    required_inputs = models.JSONField(
        default=list,
        blank=True,
        help_text="List of required input field keys approver must fill (e.g. ['po_number', 'quotation'])"
    )
    is_brand_conditional = models.BooleanField(default=False, help_text="If true, uses Brand-Specific Approval logic")
    master_workflow_criteria = models.ForeignKey(
        'MasterWorkflowCriteria',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='workflow_steps',
        help_text="Criteria to find the brand/owner for conditional approval"
    )
    is_optional = models.BooleanField(default=False, help_text="If true, step can be skipped")
    allow_adhoc = models.BooleanField(
        default=False,
        help_text="If true, approver at this step can optionally insert an ad-hoc approval step after this step"
    )
    adhoc_user = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='adhoc_step_definitions',
        help_text="Predetermined user for optional ad-hoc approval configured in Admin Workflow"
    )
    conditions = models.JSONField(
        default=list, 
        blank=True, 
        help_text="List of conditions to require/skip this step. Example: [{'field': 'total_amount', 'operator': '>', 'value': 1000000}]"
    )

    class Meta:
        db_table = 'aw_workflow_step_definition'
        ordering = ['workflow', 'step_order']
        unique_together = ['workflow', 'step_order']
        indexes = [
            models.Index(fields=['workflow', 'step_order'], name='idx_stepdef_wf_order'),
        ]

    def clean(self):
        from django.core.exceptions import ValidationError
        if self.approver_type:
            self.approver_type = str(self.approver_type).upper()
        if self.approver_type == self.ApproverType.ROLE and not self.role_required:
            raise ValidationError("role_required was not provided for ROLE-based step.")
        if self.approver_type == self.ApproverType.USER and not self.user_required:
            raise ValidationError("user_required was not provided for USER-based step.")
        if self.approver_type == self.ApproverType.TARGET_DEPT_ROLE and not self.target_department:
            raise ValidationError("target_department was not provided for TARGET_DEPT_ROLE step.")

    def save(self, *args, **kwargs):
        self.full_clean()
        super().save(*args, **kwargs)

    def __str__(self):
        if self.approver_type == self.ApproverType.ROLE:
            approver = self.role_required.code if self.role_required else "No Role"
        elif self.approver_type == self.ApproverType.USER:
            approver = self.user_required.username if self.user_required else "No User"
        elif self.approver_type == self.ApproverType.REQUESTOR:
            approver = "Requestor"
        else:
            approver = self.approver_type
        return f"Step {self.step_order}: {self.name} ({approver})"


class ApprovalRequest(models.Model):
    """
    Main transaction: stores payload from sending module.
    This is the central entity that tracks an approval process from submission to completion.
    Uses a state machine pattern for status management.
    """
    class Status(models.TextChoices):
        DRAFT = 'DRAFT', 'Draft'
        PENDING = 'PENDING', 'Pending'
        IN_PROGRESS = 'IN_PROGRESS', 'In Progress'
        APPROVED = 'APPROVED', 'Approved'
        REJECTED = 'REJECTED', 'Rejected'
        REVISED = 'REVISED', 'Revised'

    reference_id = models.CharField(
        max_length=100,
        help_text="External reference ID from the source module"
    )
    module = models.ForeignKey(
        Module,
        on_delete=models.PROTECT,
        related_name='approval_requests'
    )
    workflow = models.ForeignKey(
        WorkflowDefinition,
        on_delete=models.PROTECT,
        related_name='approval_requests'
    )
    requester = models.ForeignKey(
        User,
        on_delete=models.PROTECT,
        related_name='submitted_requests',
        help_text="User who submitted this request"
    )
    title = models.CharField(max_length=300, help_text="Brief title for the approval request")
    description = models.TextField(blank=True, default='', help_text="Optional description")
    payload = models.JSONField(
        default=dict,
        help_text="JSON payload from the source module containing all relevant data"
    )
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.DRAFT,
        db_index=True
    )
    current_step = models.PositiveIntegerField(
        default=1,
        help_text="Current step number in the approval workflow"
    )
    division = models.CharField(
        max_length=50,
        null=True,
        blank=True,
        help_text="Target division/brand code for this request"
    )
    priority = models.CharField(
        max_length=10,
        choices=[('LOW', 'Low'), ('MEDIUM', 'Medium'), ('HIGH', 'High'), ('URGENT', 'Urgent')],
        default='MEDIUM'
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'aw_approval_request'
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['status', 'current_step'], name='idx_req_status_step'),
            models.Index(fields=['module', 'status'], name='idx_req_module_status'),
            models.Index(fields=['requester', 'status'], name='idx_req_requester_status'),
            models.Index(fields=['reference_id', 'module'], name='idx_req_ref_module'),
        ]

    def __str__(self):
        return f"[{self.module.code}] {self.title} - {self.status}"


class RequestWatcher(models.Model):
    """
    Users who are given read-only access to a specific request.
    They can see details, audit logs, and discussions but cannot take action.
    """
    request = models.ForeignKey(
        ApprovalRequest,
        on_delete=models.CASCADE,
        related_name='watchers'
    )
    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name='watched_requests'
    )
    created_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        related_name='watchers_created'
    )
    created_at = models.DateTimeField(auto_now_add=True)
    deleted_at = models.DateTimeField(null=True, blank=True)
    deleted_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        related_name='watchers_deleted'
    )

    class Meta:
        db_table = 'aw_request_watcher'
        unique_together = ['request', 'user']
        verbose_name_plural = 'Request Watchers'

    def __str__(self):
        return f"{self.user.username} watching {self.request.title}"


class ApprovalStep(models.Model):
    """
    Instance of a workflow step being executed for a specific request.
    Created when a request is submitted, based on WorkflowStepDefinition.
    """
    class StepStatus(models.TextChoices):
        PENDING = 'PENDING', 'Pending'
        WAITING = 'WAITING', 'Waiting for Approval'
        APPROVED = 'APPROVED', 'Approved'
        REJECTED = 'REJECTED', 'Rejected'
        SKIPPED = 'SKIPPED', 'Skipped'
        ADDITIONAL = 'ADDITIONAL', 'Additional Action Required'

    request = models.ForeignKey(
        ApprovalRequest,
        on_delete=models.CASCADE,
        related_name='steps'
    )
    step_order = models.PositiveIntegerField(help_text="Step sequence number")
    name = models.CharField(max_length=200)
    
    approver_type = models.CharField(
        max_length=30,
        choices=WorkflowStepDefinition.ApproverType.choices,
        default=WorkflowStepDefinition.ApproverType.ROLE,
        help_text="Whether this step was assigned by role, user, dept head, or finance"
    )

    target_department = models.ForeignKey(
        'Department',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='assigned_approval_steps'
    )
    assigned_to = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='assigned_steps',
        help_text="User assigned to approve this step"
    )
    role_required = models.ForeignKey(
        Role,
        on_delete=models.PROTECT,
        related_name='approval_steps',
        null=True,
        blank=True,
        help_text="Role required for this step"
    )
    user_required = models.ForeignKey(
        User,
        on_delete=models.PROTECT,
        related_name='assigned_user_steps',
        null=True,
        blank=True,
        help_text="Specific user required for this step"
    )
    required_inputs = models.JSONField(
        default=list,
        blank=True,
        help_text="Required input keys approver must fill (e.g. ['po_number', 'quotation'])"
    )
    step_data = models.JSONField(
        default=dict,
        blank=True,
        help_text="Data entered by approver during step execution (e.g., PO Number & Quotation)"
    )
    status = models.CharField(
        max_length=20,
        choices=StepStatus.choices,
        default=StepStatus.PENDING
    )
    allow_adhoc = models.BooleanField(
        default=False,
        help_text="If true, approver at this step can optionally insert an ad-hoc approval step after this step"
    )
    adhoc_user = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='adhoc_approval_steps',
        help_text="Predetermined ad-hoc approver copied from step definition"
    )
    is_adhoc = models.BooleanField(
        default=False,
        help_text="True if dynamically inserted as an ad-hoc approval step"
    )
    adhoc_created_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_adhoc_steps',
        help_text="Approver who inserted this ad-hoc step"
    )
    comments = models.TextField(blank=True, default='', help_text="Approver comments")
    acted_at = models.DateTimeField(null=True, blank=True)
    locked_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='locked_approval_steps',
        help_text="User currently holding the lease lock on this step"
    )
    locked_at = models.DateTimeField(null=True, blank=True)
    lock_expires_at = models.DateTimeField(null=True, blank=True)

    def is_actively_locked(self, now=None):
        """Return True if this step is currently locked and the lease has not expired."""
        if not self.locked_by_id or not self.lock_expires_at:
            return False
        if now is None:
            from django.utils import timezone
            now = timezone.now()
        return self.lock_expires_at > now

    def is_locked_by_other(self, user, now=None):
        """Return True if this step is actively locked by a user other than `user`."""
        if not self.is_actively_locked(now=now):
            return False
        if not user or not getattr(user, 'id', None):
            return True
        return self.locked_by_id != user.id

    class Meta:
        db_table = 'aw_approval_step'
        ordering = ['request', 'step_order']
        unique_together = ['request', 'step_order']
        indexes = [
            models.Index(fields=['assigned_to', 'status'], name='idx_step_assignee_status'),
            models.Index(fields=['request', 'step_order'], name='idx_step_req_order'),
        ]

    def __str__(self):
        approver = "Unassigned"
        if self.assigned_to:
            approver = self.assigned_to.username
        elif self.approver_type == WorkflowStepDefinition.ApproverType.ROLE and self.role_required:
            approver = f"Role: {self.role_required.code}"
        elif self.approver_type == WorkflowStepDefinition.ApproverType.USER and self.user_required:
            approver = f"User: {self.user_required.username}"
        elif self.approver_type == WorkflowStepDefinition.ApproverType.REQUESTOR:
            approver = "Requestor"
            
        return f"Step {self.step_order}: {self.name} ({approver}) - {self.status}"


class AuditLog(models.Model):
    """
    Immutable audit trail for all approval actions.
    Records who did what, when, from where, and a snapshot of the payload at that time.
    """
    class Action(models.TextChoices):
        SUBMITTED = 'SUBMITTED', 'Submitted'
        APPROVED = 'APPROVED', 'Approved'
        REJECTED = 'REJECTED', 'Rejected'
        REVISED = 'REVISED', 'Revised'
        REASSIGNED = 'REASSIGNED', 'Reassigned'
        CANCELLED = 'CANCELLED', 'Cancelled'
        FEEDBACK = 'FEEDBACK', 'Feedback Added'
        WATCHER_ADDED = 'WATCHER_ADDED', 'Watcher Added'
        WATCHER_REMOVED = 'WATCHER_REMOVED', 'Watcher Removed'
        ADHOC_ADDED = 'ADHOC_ADDED', 'Ad-Hoc Approver Added'

    request = models.ForeignKey(
        ApprovalRequest,
        on_delete=models.CASCADE,
        related_name='audit_logs'
    )
    step = models.ForeignKey(
        ApprovalStep,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='audit_logs'
    )
    actor = models.ForeignKey(
        User,
        on_delete=models.PROTECT,
        related_name='audit_actions'
    )
    action = models.CharField(max_length=50, choices=Action.choices)
    details = models.TextField(blank=True, default='', help_text="Human-readable action details")
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    user_agent = models.TextField(blank=True, default='')
    payload_snapshot = models.JSONField(
        default=dict,
        help_text="Snapshot of the request payload at this point in time"
    )
    timestamp = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = 'aw_audit_log'
        ordering = ['-timestamp']
        indexes = [
            models.Index(fields=['request', 'timestamp'], name='idx_audit_req_time'),
            models.Index(fields=['actor', 'timestamp'], name='idx_audit_actor_time'),
        ]

    def __str__(self):
        return f"[{self.timestamp}] {self.actor} - {self.action} on {self.request}"

class RequestFeedback(models.Model):
    """
    Non-blocking feedback/discussion for an approval request.
    Can be used by SMEs or Observers to provide input without being part of the approval chain.
    """
    request = models.ForeignKey(
        ApprovalRequest,
        on_delete=models.CASCADE,
        related_name='feedbacks',
        help_text="The approval request this feedback belongs to"
    )
    user = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        related_name='feedbacks_targeted',
        null=True,
        blank=True,
        help_text="The user mentioned/targeted in this feedback"
    )
    content = models.TextField(help_text="The feedback content")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    created_by = models.ForeignKey(
        User,
        on_delete=models.PROTECT,
        related_name='feedbacks_created',
        default=1,
        help_text="The user who created this feedback"
    )

    class Meta:
        db_table = 'aw_request_feedback'
        ordering = ['created_at']

    def __str__(self):
        return f"Feedback by {self.user} on {self.request}"

class MasterWorkflowCriteria(models.Model):
    name = models.CharField(max_length=150, unique=True, help_text="Master Zone, Master Brand")
    description = models.CharField(max_length=255, null=True, blank=True)
    key_param_json = models.CharField(max_length=50, unique=True, help_text="brand_code, zone_code")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'aw_master_workflow_condition'
        ordering = ['name']

    def __str__(self):
        return f"{self.name}"
    


class Brand(models.Model):
    """
    Brand management model.
    Each brand has one owner who handles brand-conditional approval steps.
    """
    name = models.CharField(max_length=100, unique=True, help_text="Example: 'Apple', 'Samsung'")
    code = models.CharField(max_length=50, unique=True, help_text="Unique code for identification")
    owner = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='owned_brands',
        help_text="The user who handles approval for this brand"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    master_workflow_condition = models.ForeignKey(
        MasterWorkflowCriteria,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='master_workflow_conditions'
    )

    class Meta:
        db_table = 'aw_brand'
        ordering = ['name']

    def __str__(self):
        return f"{self.name} ({self.code})"


class UserBrand(models.Model):
    """
    Mapping users to brands.
    Used to track which user is responsible for which brand.
    """
    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name='user_brands'
    )
    brand = models.ForeignKey(
        Brand,
        on_delete=models.CASCADE,
        related_name='brand_users'
    )

    class Meta:
        db_table = 'aw_user_brand'
        unique_together = ['user', 'brand']

    def __str__(self):
        return f"{self.user.username} -> {self.brand.name}"


class APIAuditLog(models.Model):
    """
    Central API audit trail to log all incoming API requests, payloads, status codes, and errors.
    """
    user = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='api_audit_logs',
        help_text="User who made the request (if authenticated)"
    )
    endpoint = models.CharField(max_length=500, help_text="API Endpoint called")
    method = models.CharField(max_length=20, help_text="HTTP Method (GET, POST, etc.)")
    payload = models.JSONField(
        null=True, 
        blank=True,
        help_text="Request payload (passwords scrubbed)"
    )
    response_status = models.IntegerField(help_text="HTTP Response Status Code")
    error_message = models.TextField(
        null=True, 
        blank=True,
        help_text="Error message if the request failed"
    )
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    user_agent = models.TextField(blank=True, default='')
    execution_time_ms = models.FloatField(help_text="Execution time in milliseconds")
    timestamp = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = 'aw_api_audit_log'
        ordering = ['-timestamp']
        indexes = [
            models.Index(fields=['response_status', 'timestamp'], name='idx_api_audit_status_time'),
            models.Index(fields=['endpoint', 'timestamp'], name='idx_api_audit_endpoint_time'),
        ]

    def __str__(self):
        return f"[{self.response_status}] {self.method} {self.endpoint} at {self.timestamp}"


class CCEmailConfig(models.Model):
    """
    Configuration management for CC email recipients based on email subject options and optional ship_to.
    Specifically supports 'eorder information' and customizable subjects.
    """
    SUBJECT_CHOICES = [
        ('eorder information', 'eorder information'),
    ]

    email = models.EmailField(help_text="Email address to receive CC notifications")
    subject = models.CharField(
        max_length=150,
        default='eorder information',
        help_text="Target email subject option (e.g. 'eorder information')"
    )
    ship_to = models.CharField(
        max_length=50,
        null=True,
        blank=True,
        help_text="Target Ship To code for filtering CC recipients"
    )
    is_active = models.BooleanField(default=True, help_text="Active status flag")
    created_at = models.DateTimeField(auto_now_add=True)
    created_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='cc_email_configs',
        help_text="User who created this config"
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'aw_cc_email_config'
        ordering = ['-created_at']
        unique_together = ['email', 'subject', 'ship_to']

    def __str__(self):
        ship_to_str = f" [{self.ship_to}]" if self.ship_to else ""
        return f"{self.email} [{self.subject}]{ship_to_str} ({'Active' if self.is_active else 'Inactive'})"


# ─────────────────────────────────────────────
# Master Data Models for PR Non-Trade
# ─────────────────────────────────────────────

class MasterAsset(models.Model):
    """Master Asset data table for Asset No lookup."""
    code = models.CharField(max_length=50, unique=True, help_text="Asset Code / Tag Number")
    category = models.CharField(max_length=100, blank=True, default='')
    description = models.TextField(blank=True, default='')
    company_id = models.IntegerField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, null=True, blank=True)
    sno = models.CharField(max_length=50, blank=True, default='')

    class Meta:
        db_table = 'aw_master_asset'
        ordering = ['code']

    def __str__(self):
        return f"{self.code} - {self.description or self.category}"


class MasterWBS(models.Model):
    """Master WBS data table for WBS No lookup."""
    code = models.CharField(max_length=50, unique=True, help_text="WBS Element Code")
    description = models.CharField(max_length=255, help_text="WBS Description")
    created_at = models.DateTimeField(auto_now_add=True, null=True, blank=True)
    company_id = models.IntegerField(null=True, blank=True)

    class Meta:
        db_table = 'aw_master_wbs'
        ordering = ['code']

    def __str__(self):
        return f"{self.code} - {self.description}"


class MasterCarNumber(models.Model):
    """Master CAR / TBR Number data table for CAR/TBR lookup."""
    code = models.CharField(max_length=50, unique=True, help_text="CAR / TBR Code")
    description = models.CharField(max_length=255, blank=True, default='', help_text="CAR / TBR Description")
    company_id = models.IntegerField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, null=True, blank=True)

    class Meta:
        db_table = 'aw_master_car_number'
        ordering = ['code']

    def __str__(self):
        return f"{self.code} - {self.description}"


class MasterEquipment(models.Model):
    """Master Equipment data table for Equipment Name lookup."""
    code = models.CharField(max_length=50, unique=True, help_text="Equipment Code")
    plant = models.CharField(max_length=50, help_text="Plant")
    company_id = models.IntegerField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, null=True, blank=True)
    description = models.TextField(blank=True, default='')

    class Meta:
        db_table = 'aw_master_equipment'
        ordering = ['code']

    def __str__(self):
        return f"{self.code} - {self.plant}"


class MasterGoods(models.Model):
    """Master Goods data table for Goods Code lookup."""
    code = models.CharField(max_length=50, unique=True, help_text="Goods Code")
    description = models.TextField(blank=True, default='')
    unit = models.CharField(max_length=50, default='PCS')
    created_at = models.DateTimeField(auto_now_add=True, null=True, blank=True)
    active_status = models.CharField(max_length=5, blank=True, null=True)
    dtfractstatus = models.CharField(max_length=25, blank=True, null=True)
    plant = models.CharField(max_length=10, blank=True, null=True)
    sloc = models.CharField(max_length=10, blank=True, null=True)
    company_id = models.IntegerField(null=True, blank=True)
    
    class Meta:
        db_table = 'aw_master_goods'
        ordering = ['code']

    def __str__(self):
        return f"{self.code} - {self.description} ({self.unit})"


# ─────────────────────────────────────────────
# PR Non-Trade Models & Running Number Sequence
# ─────────────────────────────────────────────

class PRNonTradeSequence(models.Model):
    """Sequence counter for generating PR Non-Trade running numbers per year and company/code_name."""
    code_name = models.CharField(max_length=50)
    year = models.IntegerField()
    last_number = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = 'aw_pr_non_trade_sequence'
        unique_together = ['code_name', 'year']

    def __str__(self):
        return f"{self.code_name}/{self.year}: {self.last_number}"


class PRNonTrade(models.Model):
    """
    PR Non-Trade Header Model to save form data (Draft and Submitted).
    Format: PR/{code_name}/NT/{year}/{6_digit_running_number}
    """
    STATUS_CHOICES = [
        ('DRAFT', 'Draft'),
        ('SUBMITTED', 'Submitted'),
        ('REVISE', 'Revise'),
        ('CANCELLED', 'Cancelled'),
    ]

    GOODS_SERVICE_CHOICES = [
        ('lumpsum', 'Lumpsum'),
        ('not_lumpsum', 'Not Lumpsum'),
    ]

    PURCHASE_TYPE_CHOICES = [
        ('asset', 'Asset'),
        ('non_asset', 'Non Asset'),
    ]

    ASSET_TYPE_CHOICES = [
        ('non_wbs', 'Non WBS'),
        ('wbs', 'WBS'),
    ]

    transaction_id = models.CharField(
        max_length=100,
        unique=True,
        null=True,
        blank=True,
        db_index=True,
        help_text="Format: PR/{code_name}/NT/{year}/{6_digit_running_number}"
    )
    transaction_date = models.DateField(default=timezone.localdate)
    requestor = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name='pr_non_trade_requests'
    )
    requestor_name = models.CharField(max_length=255)
    requester_department = models.CharField(max_length=255, blank=True, default='')
    requester_company = models.CharField(max_length=255, blank=True, default='')

    # General Data
    purpose = models.TextField(blank=True, default='')
    goods_service_type = models.CharField(
        max_length=20,
        choices=GOODS_SERVICE_CHOICES,
        default='not_lumpsum'
    )
    purchase_type = models.CharField(
        max_length=20,
        choices=PURCHASE_TYPE_CHOICES,
        default='non_asset'
    )
    car_tbr_no = models.CharField(max_length=100, blank=True, default='')
    asset_type = models.CharField(
        max_length=20,
        choices=ASSET_TYPE_CHOICES,
        blank=True,
        default=''
    )
    asset_no = models.CharField(max_length=100, blank=True, default='')
    wbs_no = models.CharField(max_length=100, blank=True, default='')
    equipment_name = models.CharField(max_length=255, blank=True, default='')

    submission_remark = models.TextField(blank=True, default='')
    status = models.CharField(
        max_length=20,
        choices=STATUS_CHOICES,
        default='DRAFT'
    )
    approval_request = models.ForeignKey(
        ApprovalRequest,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='pr_non_trade_headers'
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'aw_pr_non_trade'
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.transaction_id or 'Draft'} - {self.requestor_name} ({self.status})"

    @classmethod
    def generate_transaction_id(cls, code_name='HO', date_obj=None):
        if not date_obj:
            date_obj = timezone.localdate()
        year = date_obj.year
        code_clean = (code_name or 'HO').upper().replace(' ', '_')
        
        with transaction.atomic():
            seq, _ = PRNonTradeSequence.objects.select_for_update().get_or_create(
                code_name=code_clean,
                year=year,
                defaults={'last_number': 0}
            )
            seq.last_number += 1
            seq.save()
            running_num = f"{seq.last_number:06d}"
            return f"PR/{code_clean}/NT/{year}/{running_num}"


class PRNonTradeItem(models.Model):
    """Detail items for PR Non-Trade form."""
    pr_non_trade = models.ForeignKey(
        PRNonTrade,
        on_delete=models.CASCADE,
        related_name='items'
    )
    item_order = models.PositiveIntegerField(default=1)
    goods_code = models.CharField(max_length=100)
    description = models.CharField(max_length=255)
    unit = models.CharField(max_length=50, default='PCS')
    quantity = models.IntegerField(default=1)
    remark = models.TextField(blank=True, default='')

    class Meta:
        db_table = 'aw_pr_non_trade_item'
        ordering = ['item_order', 'id']

    def __str__(self):
        return f"[{self.goods_code}] {self.description} x {self.quantity} {self.unit}"


class FormSubmission(models.Model):
    """
    Generic submission table for dynamic/portal forms (e.g., Form PIK and future forms).
    Retains Draft and Submitted records and links to ApprovalRequest once submitted.
    """
    class Status(models.TextChoices):
        DRAFT = 'DRAFT', 'Draft'
        SUBMITTED = 'SUBMITTED', 'Submitted'
        IN_PROGRESS = 'IN_PROGRESS', 'In Progress'
        APPROVED = 'APPROVED', 'Approved'
        REJECTED = 'REJECTED', 'Rejected'
        REVISED = 'REVISED', 'Revised'

    module = models.ForeignKey(
        Module,
        on_delete=models.CASCADE,
        related_name='form_submissions',
        help_text="Source form module (e.g. PIK)"
    )
    workflow = models.ForeignKey(
        WorkflowDefinition,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='form_submissions',
        help_text="Workflow used when submitting this form"
    )
    approval_request = models.OneToOneField(
        ApprovalRequest,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='form_submission',
        help_text="Linked ApprovalRequest after submission"
    )
    transaction_id = models.CharField(max_length=100, unique=True, db_index=True)
    requester = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name='form_submissions'
    )
    title = models.CharField(max_length=300)
    department = models.CharField(max_length=150, blank=True, default='')
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.DRAFT,
        db_index=True
    )
    payload = models.JSONField(default=dict)
    is_test = models.BooleanField(default=False, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'aw_form_submission'
        ordering = ['-created_at']

    def __str__(self):
        return f"[{self.module.code}] {self.transaction_id} ({self.status})"

    @classmethod
    def generate_transaction_id(cls, module_code='FORM', date_obj=None):
        if not date_obj:
            date_obj = timezone.localdate()
        year = date_obj.year
        prefix = (module_code or 'FORM').upper().replace(' ', '_')
        seq_key = f"FORM_{prefix}"[:50]
        with transaction.atomic():
            seq, _ = PRNonTradeSequence.objects.select_for_update().get_or_create(
                code_name=seq_key,
                year=year,
                defaults={'last_number': 0},
            )
            seq.last_number += 1
            seq.save()
            candidate = f"{prefix}/{year}/{seq.last_number:06d}"
            while cls.objects.filter(transaction_id=candidate).exists():
                seq.last_number += 1
                seq.save()
                candidate = f"{prefix}/{year}/{seq.last_number:06d}"
            return candidate


class PikScope(models.Model):
    """Master Scope Pekerjaan for Form PIK (Level 1)."""
    name = models.CharField(max_length=150, unique=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        db_table = 'aw_pik_scope'
        ordering = ['id']

    def __str__(self):
        return self.name


class PikWorkCategory(models.Model):
    """Master Kategori Pekerjaan under PikScope (Level 2)."""
    scope = models.ForeignKey(PikScope, on_delete=models.CASCADE, related_name='categories')
    name = models.CharField(max_length=200)
    is_active = models.BooleanField(default=True)

    class Meta:
        db_table = 'aw_pik_work_category'
        unique_together = ['scope', 'name']
        ordering = ['id']

    def __str__(self):
        return f"{self.scope.name} - {self.name}"


class PikWorkSubCategory(models.Model):
    """Master Sub Kategori Pekerjaan under PikWorkCategory (Level 3)."""
    category = models.ForeignKey(PikWorkCategory, on_delete=models.CASCADE, related_name='sub_categories')
    name = models.CharField(max_length=255)
    is_active = models.BooleanField(default=True)

    class Meta:
        db_table = 'aw_pik_work_subcategory'
        unique_together = ['category', 'name']
        ordering = ['id']

    def __str__(self):
        return f"{self.category.name} - {self.name}"


class Contractor(models.Model):
    """Master Kontraktor for Form PIK / Work Permit."""
    code = models.CharField(max_length=100, unique=True)
    name = models.CharField(max_length=200)
    last_update = models.DateField(null=True, blank=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        db_table = 'aw_contractor'
        ordering = ['name']

    def __str__(self):
        return f"{self.name} ({self.code})"


class ContractorEmployee(models.Model):
    """Master Karyawan Kontraktor (NRP & Nama Pekerja) linked to Contractor."""
    contractor = models.ForeignKey(Contractor, on_delete=models.CASCADE, related_name='employees')
    employee_id = models.CharField(max_length=50, db_index=True)
    display_name = models.CharField(max_length=200)
    is_active = models.BooleanField(default=True)

    class Meta:
        db_table = 'aw_contractor_employee'
        unique_together = ['contractor', 'employee_id', 'display_name']
        ordering = ['display_name']

    def __str__(self):
        return f"[{self.employee_id}] {self.display_name}"



