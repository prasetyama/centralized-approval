import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Clock, History, RotateCcw, Lock, ShieldCheck, ArrowRightLeft } from 'lucide-react';
import { useState, useEffect } from 'react';
import api, { getCookie } from '@/services/api';
import { useToast } from '@/context/ToastContext';
import { Button } from '@/components/atoms/Button';
import { Badge } from '@/components/atoms/Badge';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/atoms/Card';
import { PayloadRenderer } from '@/components/molecules/PayloadRenderer';
import { Timeline } from '@/components/molecules/Timeline';
import { ActionButtons } from '@/components/molecules/ActionButtons';
import { DelegateModal } from '@/components/molecules/DelegateModal';
import { FeedbackList } from '@/components/molecules/FeedbackList';
import { FeedbackForm } from '@/components/molecules/FeedbackForm';
import { useAuth } from '@/context/AuthContext';
import { formatDate } from '@/lib/utils';
import { MessageSquare, ListTodo, Eye, Plus, AlertCircle } from 'lucide-react';
import { AddWatcherModal } from '@/components/molecules/AddWatcherModal';
import { ConfirmationModal } from '@/components/molecules/ConfirmationModal';
import { WatcherAvatarGroup } from '@/components/molecules/WatcherAvatarGroup';
import { ActivityTimeline } from '@/components/organisms/ActivityTimeline';
import { AttachmentList, AttachmentItem } from '@/components/molecules/AttachmentList';
import { PikSecondStageForm } from '@/components/molecules/PikSecondStageForm';

const extractAttachmentsFromDetail = (detail: any): AttachmentItem[] => {
    if (!detail) return [];
    const items: AttachmentItem[] = [];
    const seenKeys = new Set<string>();
    let counter = 1;

    const processItem = (rawItem: any, sourceLabel: string) => {
        if (!rawItem) return;

        if (Array.isArray(rawItem)) {
            rawItem.forEach((sub) => processItem(sub, sourceLabel));
            return;
        }

        if (typeof rawItem === 'object' && rawItem !== null) {
            if (rawItem.name || rawItem.data || rawItem.url || rawItem.file_path) {
                const fileData = rawItem.data || rawItem.base64 || '';
                const fileUrl = rawItem.url || rawItem.file_path || '';
                const fileName = rawItem.name || rawItem.filename || `Attachment-${counter}`;
                const fileSize = rawItem.size || '';

                const key = fileData ? fileData.slice(0, 300) : fileUrl ? fileUrl : `${fileName}_${fileSize}`;
                if (seenKeys.has(key)) return;
                seenKeys.add(key);

                items.push({
                    id: `att-${counter++}`,
                    name: fileName,
                    size: rawItem.size,
                    type: rawItem.type || rawItem.content_type,
                    data: fileData || undefined,
                    url: fileUrl || undefined,
                    source: sourceLabel,
                    value: rawItem.value,
                    remark: rawItem.remark,
                });
            }
            return;
        }

        if (typeof rawItem === 'string' && rawItem.trim()) {
            const str = rawItem.trim();
            if (str.startsWith('data:') || str.startsWith('http://') || str.startsWith('https://') || str.startsWith('/media/')) {
                const key = str.slice(0, 300);
                if (seenKeys.has(key)) return;
                seenKeys.add(key);

                let name = `Attachment-${counter}`;
                if (str.includes('name=')) {
                    name = str.split('name=')[1].split(';')[0];
                }
                items.push({
                    id: `att-${counter++}`,
                    name,
                    data: str.startsWith('data:') ? str : undefined,
                    url: !str.startsWith('data:') ? str : undefined,
                    source: sourceLabel,
                });
            }
        }
    };

    // 1. Process steps first to get specific step source labels
    if (Array.isArray(detail.steps)) {
        detail.steps.forEach((step: any) => {
            if (step.step_data) {
                const stepLabel = step.name || `Step ${step.step_order}`;
                if (step.step_data.quotation) {
                    processItem(step.step_data.quotation, `${stepLabel}`);
                }
                if (step.step_data.attachments) {
                    processItem(step.step_data.attachments, `${stepLabel}`);
                }
                if (step.step_data.files) {
                    processItem(step.step_data.files, `${stepLabel}`);
                }
            }
        });
    }

    // 2. Process payload (if not already added from a step)
    if (detail.payload) {
        if (detail.payload.quotation) processItem(detail.payload.quotation, 'Payload Quotation');
        if (detail.payload.attachments) processItem(detail.payload.attachments, 'Payload Attachment');
        if (detail.payload.files) processItem(detail.payload.files, 'Payload File');
    }

    return items;
};

const extractAvailableQuotations = (detail: any): any[] => {
    if (!detail) return [];
    const list: any[] = [];
    const seen = new Set<string>();

    const addQuotation = (item: any, sourceLabel?: string) => {
        if (!item) return;
        if (Array.isArray(item)) {
            item.forEach((sub) => addQuotation(sub, sourceLabel));
            return;
        }
        if (typeof item === 'object') {
            const key = item.name || item.url || item.data || JSON.stringify(item);
            if (!seen.has(key)) {
                seen.add(key);
                list.push({
                    id: key,
                    name: item.name || 'Quotation File',
                    size: item.size || 0,
                    type: item.type || item.content_type || 'application/octet-stream',
                    data: item.data,
                    url: item.url,
                    source: sourceLabel || 'Purchasing',
                    value: item.value,
                    remark: item.remark,
                    raw: item,
                });
            }
        } else if (typeof item === 'string' && item.trim()) {
            const str = item.trim();
            if (!seen.has(str)) {
                seen.add(str);
                list.push({
                    id: str,
                    name: str.includes('/') ? str.split('/').pop() : str,
                    size: 0,
                    type: 'application/octet-stream',
                    url: str.startsWith('http') || str.startsWith('/media') ? str : undefined,
                    data: str.startsWith('data:') ? str : undefined,
                    source: sourceLabel || 'Purchasing',
                    raw: str,
                });
            }
        }
    };

    // 1. Look in steps step_data (purchasing or earlier steps)
    if (Array.isArray(detail.steps)) {
        detail.steps.forEach((step: any) => {
            if (step.step_data?.quotation) {
                addQuotation(step.step_data.quotation, step.name || `Step ${step.step_order}`);
            }
        });
    }

    // 2. Look in payload.quotation
    if (detail.payload?.quotation) {
        addQuotation(detail.payload.quotation, 'Payload Quotation');
    }

    return list;
};

const extractSelectedQuotation = (detail: any): any => {
    if (!detail) return null;
    if (detail.payload?.approval_quotation) {
        return {
            quotation: detail.payload.approval_quotation,
            approvedBy: detail.payload.approved_by || 'Pemohon',
            stepName: 'Payload Data',
        };
    }
    if (Array.isArray(detail.steps)) {
        for (const step of detail.steps) {
            if (step.step_data?.approval_quotation) {
                return {
                    quotation: step.step_data.approval_quotation,
                    approvedBy: step.assigned_to_name || step.assignee_name || step.action_by_name || 'Approver',
                    stepName: step.name || `Step ${step.step_order}`,
                    actionDate: step.acted_at || step.action_date,
                    comments: step.comments,
                };
            }
        }
    }
    return null;
};


export const ApprovalDetailPage = () => {
    const { id } = useParams();
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const { user } = useAuth();
    const { addToast } = useToast();
    const [isDelegateModalOpen, setIsDelegateModalOpen] = useState(false);
    const [isAddWatcherModalOpen, setIsAddWatcherModalOpen] = useState(false);
    const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
    const [watcherToRemove, setWatcherToRemove] = useState<{ id: number, name: string } | null>(null);
    const [activeTab, setActiveTab] = useState<'timeline' | 'activity' | 'discussion'>('timeline');
    const [lockInfo, setLockInfo] = useState<{
        acquired: boolean;
        is_locked: boolean;
        is_locked_by_other: boolean;
        locked_by: number | null;
        locked_by_name: string | null;
        locked_by_email: string | null;
        locked_at: string | null;
        lock_expires_at: string | null;
    } | null>(null);
    const { data: request, isLoading, isError } = useQuery({
        queryKey: ['workflow-detail', id],
        queryFn: () => api.get(`/workflow/${id}`),
        retry: false,
    });

    const detail = request as any;
    const activeStep = detail?.steps?.find((s: any) => s.step_order === detail.current_step);

    const isRequestor = Boolean(
        user && detail && (
            (detail.requester && user.id && Number(detail.requester) === Number(user.id)) ||
            (detail.requester_email && user.email && detail.requester_email.toLowerCase() === user.email.toLowerCase())
        )
    );

    const isApprover = (() => {
        if (!activeStep || !detail) return false;

        if (detail.status !== 'IN_PROGRESS' && detail.status !== 'WAITING') return false;
        if (activeStep.status !== 'WAITING') return false;

        if (user?.is_superuser) return true;

        // Use email for matching since user.id is from SSO and activeStep.assigned_to is from local DB
        if (activeStep.assigned_to_email) {
            return activeStep.assigned_to_email.toLowerCase() === (user?.email || '').toLowerCase();
        }
        if (activeStep.approver_type === 'USER' && activeStep.user_required_email === user?.email) return true;
        if (activeStep.approver_type === 'ROLE' && activeStep.role_required == user?.role) return true;
        if (activeStep.approver_type === 'REQUESTOR' && (detail?.requester_email === user?.email || activeStep.assigned_to_email === user?.email || detail?.requester === user?.id)) return true;
        if (activeStep.approver_type === 'TARGET_DEPT_ROLE') {
            const stepDept = (activeStep.target_department_name || '').trim().toLowerCase();
            const userDept = (user?.department || '').trim().toLowerCase();
            if (stepDept && userDept && (stepDept === userDept || stepDept.includes(userDept) || userDept.includes(stepDept))) return true;
        }

        return false;
    })();

    useEffect(() => {
        setLockInfo(null);
    }, [id, detail?.current_step]);

    useEffect(() => {
        if (!id || detail?.status !== 'IN_PROGRESS' || !activeStep || activeStep.status !== 'WAITING' || !isApprover) {
            return;
        }

        let isMounted = true;

        const syncLock = async () => {
            try {
                const res: any = await api.post(`/workflow/${id}/lock`, { action: 'lock' });
                if (isMounted && res?.data) {
                    setLockInfo((prev) => {
                        if (prev?.is_locked_by_other && !res.data.is_locked_by_other) {
                            queryClient.invalidateQueries({ queryKey: ['workflow-detail', id] });
                        }
                        return res.data;
                    });
                }
            } catch {
                // Ignore transient errors during heartbeat
            }
        };

        syncLock();
        const intervalId = window.setInterval(syncLock, 20000);

        const releaseLock = () => {
            const token = getCookie('sso_token');
            fetch(`/api/v1/workflow/${id}/lock`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...(token ? { Authorization: `Bearer ${token}` } : {}),
                },
                body: JSON.stringify({ action: 'unlock' }),
                keepalive: true,
            }).catch(() => { });
        };

        window.addEventListener('beforeunload', releaseLock);

        return () => {
            isMounted = false;
            window.clearInterval(intervalId);
            window.removeEventListener('beforeunload', releaseLock);
            releaseLock();
        };
    }, [id, detail?.status, detail?.current_step, activeStep?.id, activeStep?.status, isApprover, queryClient]);

    const actionMutation = useMutation({
        mutationFn: ({ action, comments, dlvdate, step_data }: { action: string, comments: string, dlvdate?: string, step_data?: Record<string, any> }) =>
            api.post(`/workflow/${id}/${action}`, { comments, dlvdate, step_data, ...(step_data || {}) }),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['workflow-detail', id] });
            queryClient.invalidateQueries({ queryKey: ['inbox'] });
            queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
        },
    });

    const delegateMutation = useMutation({
        mutationFn: ({ new_assignee_id, comments }: { new_assignee_id: number, comments: string }) =>
            api.post(`/workflow/${id}/delegate`, { new_assignee_id, comments }),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['workflow-detail', id] });
            queryClient.invalidateQueries({ queryKey: ['inbox'] });
            queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
            setIsDelegateModalOpen(false);
            addToast('Approval step redirected successfully', 'success');
        },
        onError: (err: any) => {
            addToast(typeof err === 'string' ? err : (err?.message || 'Failed to redirect approval step'), 'error');
        },
    });

    const feedbackMutation = useMutation({
        mutationFn: ({ content, mentionedUserId }: { content: string, mentionedUserId: number | null }) =>
            api.post(`/feedback/`, { request: id, content, user: mentionedUserId }),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['workflow-detail', id] });
        },
    });

    const addWatcherMutation = useMutation({
        mutationFn: (userId: number) =>
            api.post(`/workflow/${id}/watchers`, { user_id: userId }),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['workflow-detail', id] });
            setIsAddWatcherModalOpen(false);
        },
    });

    const removeWatcherMutation = useMutation({
        mutationFn: (watcherId: number) =>
            api.delete(`/workflow/watchers/remove`, { data: { watcher_id: watcherId } }),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['workflow-detail', id] });
            setIsConfirmModalOpen(false);
            setWatcherToRemove(null);
        },
        onError: (error) => {
            alert(error);
        },
    });

    const getStatusVariant = (status: string) => {
        switch (status) {
            case 'APPROVED': return 'success';
            case 'REJECTED': return 'error';
            case 'IN_PROGRESS': return 'info';
            default: return 'outline';
        }
    };

    const backToApprovalList = () => {
        navigate('/approval', { replace: true });
    };

    if (isError) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] p-8 text-center animate-in fade-in duration-500">
                <div className="p-6 rounded-full bg-red-50 text-red-600 mb-6 ring-8 ring-red-50/50">
                    <AlertCircle size={48} />
                </div>
                <h2 className="text-3xl font-extrabold text-slate-900 mb-3 tracking-tight">Access Denied</h2>
                <div className="flex gap-4">
                    <Button variant="outline" onClick={() => backToApprovalList()} className="font-bold px-8 h-12 rounded-xl">
                        Go Back
                    </Button>
                    <Button onClick={() => window.location.reload()} className="bg-slate-900 text-white font-bold px-8 h-12 rounded-xl shadow-lg shadow-slate-200">
                        Retry
                    </Button>
                </div>
            </div>
        );
    }

    if (isLoading) {
        return (
            <div className="p-8 text-center text-slate-500 animate-pulse">
                <div className="h-8 w-48 bg-slate-200 rounded mx-auto mb-8"></div>
                <div className="grid grid-cols-3 gap-8">
                    <div className="col-span-2 h-[600px] bg-slate-100 rounded-xl"></div>
                    <div className="h-[600px] bg-slate-100 rounded-xl"></div>
                </div>
            </div>
        );
    }

    if (!detail) return null;

    const allAttachments = extractAttachmentsFromDetail(detail);
    const availableQuotations = extractAvailableQuotations(detail);
    const selectedQuotation = extractSelectedQuotation(detail);

    const stepLockedByName = lockInfo
        ? lockInfo.locked_by_name
        : (activeStep?.locked_by_name || null);
    const stepLockedByEmail = lockInfo
        ? lockInfo.locked_by_email
        : (activeStep?.locked_by_email || null);
    const isLockedByOther = lockInfo
        ? lockInfo.is_locked_by_other
        : Boolean(
            activeStep?.locked_by &&
            activeStep?.locked_by_email &&
            user?.email &&
            activeStep.locked_by_email.toLowerCase() !== user.email.toLowerCase()
        );
    const isLockedByMe = lockInfo
        ? Boolean(lockInfo.acquired && lockInfo.is_locked && !lockInfo.is_locked_by_other)
        : Boolean(
            activeStep?.locked_by &&
            activeStep?.locked_by_email &&
            user?.email &&
            activeStep.locked_by_email.toLowerCase() === user.email.toLowerCase()
        );
    const isSharedTeamStep = Boolean(
        activeStep &&
        (activeStep.approver_type === 'TARGET_DEPT_ROLE' ||
            activeStep.approver_type === 'PURCH_DEPT_HEAD' ||
            activeStep.approver_type === 'ROLE')
    );

    // Check watcher using email mapping
    const isWatcher = detail?.watchers?.some((w: any) => w.user_email === user?.email);

    const isUrgentOrder = detail?.payload?.order_type === '3'

    const isScmStep =
        activeStep &&
        (activeStep.step_order === 2 ||
            activeStep.name?.toUpperCase().includes('SCM') ||
            String(activeStep.role_required || '').toUpperCase().includes('SCM') ||
            String(activeStep.role_name || '').toUpperCase().includes('SCM'));

    const showDlvDateForm = Boolean(isScmStep && isUrgentOrder);

    const quotationStep = detail?.steps?.find((s: any) => {
        const keys = (s.required_inputs || []).map((i: any) => (typeof i === 'string' ? i : i.key));
        return keys.includes('quotation');
    });

    const isBeforeQuotationStep = Boolean(
        activeStep && (!quotationStep || activeStep.step_order <= quotationStep.step_order)
    );

    const canRevise = Boolean(
        isApprover &&
        detail?.status === 'IN_PROGRESS' &&
        activeStep &&
        detail.workflow !== 4 && detail.workflow !== 5
    );

    const lastRevisedLog = detail?.audit_logs?.find((log: any) => log.action === 'REVISED');

    return (
        <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                    <Button variant="ghost" size="icon" onClick={() => backToApprovalList()} className="rounded-full">
                        <ArrowLeft size={20} />
                    </Button>
                    <div className="flex flex-col w-full gap-2">
                        <div className="flex flex-col md:flex-row gap-2">
                            <h1 className="text-2xl font-bold text-slate-900">{detail.title}</h1>
                            <Badge variant={getStatusVariant(detail.status)} className="w-fit justify-center">{detail.status}</Badge>
                        </div>
                        <p className="text-sm text-slate-500 font-medium">
                            Reference: <span className="text-slate-900 font-bold">{detail.reference_id}</span> •
                            Submitted {formatDate(detail.created_at)}
                        </p>
                    </div>
                </div>
                <div className="flex items-center gap-6 flex-row">
                    {user?.is_superuser && detail.status === 'IN_PROGRESS' && activeStep && activeStep.status === 'WAITING' && (
                        <Button
                            variant="outline"
                            className="bg-purple-50 text-purple-600 border-purple-200 hover:bg-purple-100 hover:text-purple-700 font-bold"
                            onClick={() => setIsDelegateModalOpen(true)}
                        >
                            <ArrowRightLeft size={18} className="mr-2" />
                            Redirect Approval
                        </Button>
                    )}

                    {detail.watchers?.length > 0 && (
                        <WatcherAvatarGroup
                            watchers={detail.watchers}
                            onRemove={(watcher) => {
                                setWatcherToRemove(watcher);
                                setIsConfirmModalOpen(true);
                            }}
                        />
                    )}

                    {!isWatcher && <Button
                        variant="outline"
                        className="bg-indigo-50 text-indigo-600 border-indigo-200 hover:bg-indigo-100 hover:text-indigo-700 font-bold"
                        onClick={() => setIsAddWatcherModalOpen(true)}
                    >
                        <Plus size={18} className="mr-2" />
                        Add Watcher
                    </Button>
                    }
                </div>
            </div>

            {detail?.status === 'IN_PROGRESS' && isLockedByOther && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-900 shadow-sm flex items-start gap-3 animate-in fade-in">
                    <Lock size={20} className="text-amber-600 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                        <p className="text-sm font-bold text-amber-900">
                            Being opened by {stepLockedByName || stepLockedByEmail || 'User Lain'}
                        </p>
                        <p className="text-xs text-amber-800 leading-relaxed">
                            This request submission is currently being opened by <strong>{stepLockedByName || stepLockedByEmail}</strong>. To prevent double approval, the action button is temporarily locked until this user finishes or closes this page.
                        </p>
                    </div>
                </div>
            )}

            {((detail?.status === 'IN_PROGRESS' && quotationStep && activeStep?.step_order === quotationStep.step_order) || detail?.status === 'REVISED') && lastRevisedLog && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-4 text-amber-900 shadow-sm flex items-start gap-3 animate-in fade-in">
                    <RotateCcw size={20} className="text-amber-600 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                        <p className="text-sm font-bold text-amber-900">
                            {detail?.status === 'REVISED'
                                ? 'Attention: The request requires revision from the requester'
                                : 'Attention: This request requires revision from the quotation team'}
                        </p>
                        <p className="text-xs text-amber-800 leading-relaxed">{lastRevisedLog.details}</p>
                    </div>
                </div>
            )}

            {(() => {
                const isPikSecondStage = Boolean(
                    detail?.status === 'IN_PROGRESS' &&
                    isApprover === true &&
                    !isLockedByOther &&
                    activeStep?.approver_type === 'REQUESTOR' &&
                    String(detail?.module_code || '').toLowerCase().includes('pik')
                );
                const isPikRevision = isPikSecondStage && Boolean(
                    detail?.payload?.jsa || detail?.payload?.jsea || lastRevisedLog
                );

                return (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                        <div className="lg:col-span-2 space-y-8">

                            {!isPikRevision && (
                                <PayloadRenderer
                                    moduleCode={detail.module_code}
                                    payload={detail.payload}
                                />
                            )}

                            {isPikSecondStage && (
                                <PikSecondStageForm
                                    initialPayload={detail?.payload}
                                    isLoading={actionMutation.isPending}
                                    onSubmit={async (comments, step_data) => {
                                        await actionMutation.mutateAsync({ action: 'approve', comments, step_data });
                                    }}
                                />
                            )}

                            {(allAttachments.length > 0 || !!selectedQuotation) && (
                                <Card className="border-slate-100 bg-white shadow-sm overflow-hidden p-6">
                                    <AttachmentList
                                        attachments={allAttachments}
                                        title="Attachment"
                                        selectedQuotation={selectedQuotation}
                                        hideActions={isRequestor}
                                    />
                                </Card>
                            )}

                            <Card className="border-slate-100 bg-white shadow-sm overflow-hidden">
                                <CardHeader className="bg-slate-50/50 border-b border-slate-100 flex flex-row items-center gap-3">
                                    <History size={18} className="text-slate-400" />
                                    <CardTitle className="text-base uppercase tracking-wider text-slate-500 font-bold">Request Summary</CardTitle>
                                </CardHeader>
                                <CardContent className="p-6 mb-6">
                                    <div className="grid grid-cols-2 gap-8">
                                        <div className="space-y-4">
                                            <div>
                                                <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Requester</p>
                                                <p className="text-sm font-semibold text-slate-900">{detail.requester_name}</p>
                                                <p className="text-xs text-slate-500">{detail.requester_email}</p>
                                            </div>
                                            <div>
                                                <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Module Source</p>
                                                <p className="text-sm font-semibold text-slate-900">{detail.module_name}</p>
                                            </div>
                                        </div>
                                        <div className="space-y-4">
                                            <div>
                                                <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Current Location</p>
                                                <div className="flex items-center gap-2 mt-1">
                                                    <Clock size={14} className="text-blue-500" />
                                                    <p className="text-sm font-bold text-blue-700">Step {detail.current_step} of {detail.workflow_name}</p>
                                                </div>
                                            </div>
                                            <div>
                                                <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Priority</p>
                                                <Badge variant={detail.priority === 'URGENT' ? 'error' : 'secondary'}>{detail.priority}</Badge>
                                            </div>
                                        </div>
                                    </div>
                                    <div className="mt-8 pt-8 border-t border-slate-100">
                                        <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Internal Description</p>
                                        <p className="text-sm text-slate-600 leading-relaxed italic">
                                            {detail.description || 'No description provided.'}
                                        </p>
                                    </div>
                                </CardContent>
                            </Card>
                        </div>

                        <div className="space-y-8">
                            <Card className="shadow-lg border-slate-100 bg-white overflow-hidden">
                                <div className="flex border-b border-slate-100">
                                    <button
                                        onClick={() => setActiveTab('timeline')}
                                        className={`flex-1 py-4 text-sm font-bold flex items-center justify-center gap-2 transition-all ${activeTab === 'timeline'
                                            ? 'text-indigo-600 bg-indigo-50/30 border-b-2 border-indigo-600'
                                            : 'text-slate-400 hover:text-slate-600 hover:bg-slate-50'
                                            }`}
                                    >
                                        <ListTodo size={18} />
                                        Approvals
                                    </button>
                                    <button
                                        onClick={() => setActiveTab('discussion')}
                                        className={`flex-1 py-4 text-sm font-bold flex items-center justify-center gap-2 transition-all relative ${activeTab === 'discussion'
                                            ? 'text-indigo-600 bg-indigo-50/30 border-b-2 border-indigo-600'
                                            : 'text-slate-400 hover:text-slate-600 hover:bg-slate-50'
                                            }`}
                                    >
                                        <MessageSquare size={18} />
                                        Discussion
                                        {detail.feedbacks?.length > 0 && (
                                            <span className="absolute top-3 right-4 bg-indigo-600 text-white text-[10px] w-5 h-5 rounded-full flex items-center justify-center border-2 border-white shadow-sm">
                                                {detail.feedbacks.length}
                                            </span>
                                        )}
                                    </button>
                                    <button
                                        onClick={() => setActiveTab('activity')}
                                        className={`flex-1 py-4 text-sm font-bold flex items-center justify-center gap-2 transition-all relative ${activeTab === 'activity'
                                            ? 'text-indigo-600 bg-indigo-50/30 border-b-2 border-indigo-600'
                                            : 'text-slate-400 hover:text-slate-600 hover:bg-slate-50'
                                            }`}
                                    >
                                        <History size={18} />
                                        Activity Log
                                    </button>
                                </div>
                                <CardContent className="p-0">
                                    {activeTab === 'timeline' ? (
                                        <div className="p-6 max-h-[500px] overflow-y-auto">
                                            <Timeline
                                                steps={detail.steps}
                                                currentStep={detail.current_step}
                                                hideAttachmentActions={isRequestor}
                                            />
                                        </div>
                                    ) : activeTab === 'activity' ? (
                                        <div className="p-6 max-h-[500px] overflow-y-auto bg-slate-50/30">
                                            <ActivityTimeline
                                                logs={detail.audit_logs || []}
                                            />
                                        </div>
                                    ) : (
                                        <div className="p-6 space-y-8">
                                            <FeedbackForm
                                                onSubmit={async (content, mentionedUserId) => { await feedbackMutation.mutateAsync({ content, mentionedUserId }); }}
                                                isLoading={feedbackMutation.isPending}
                                            />
                                            <div className="pt-6 border-t border-slate-100 max-h-[400px] overflow-y-auto">
                                                <h3 className="text-sm font-bold text-slate-900 mb-4 flex items-center gap-2">
                                                    Feedback
                                                    <Badge variant="secondary" className="rounded-full h-5 min-w-[20px] flex items-center justify-center p-0">
                                                        {detail.feedbacks?.length || 0}
                                                    </Badge>
                                                </h3>
                                                <FeedbackList
                                                    feedbacks={detail.feedbacks || []}
                                                />
                                            </div>
                                        </div>
                                    )}
                                </CardContent>
                            </Card>

                            {detail?.status === 'IN_PROGRESS' && isLockedByOther && (
                                <div className="rounded-xl border border-amber-300 bg-amber-50/90 p-4 text-amber-900 shadow-sm flex items-start gap-3 animate-in fade-in">
                                    <Lock size={18} className="text-amber-600 shrink-0 mt-0.5" />
                                    <div className="space-y-1">
                                        <p className="text-sm font-bold text-amber-900">
                                            Being opened by {stepLockedByName || stepLockedByEmail || 'User Lain'}
                                        </p>
                                        <p className="text-xs text-amber-800 leading-relaxed">
                                            The action button cannot be used because this document is currently being opened/processed by <strong>{stepLockedByName || stepLockedByEmail}</strong>. The page will automatically reopen once that user has finished or refresh the page manually.
                                        </p>
                                    </div>
                                </div>
                            )}

                            {detail?.status === 'IN_PROGRESS' && isApprover && isLockedByMe && isSharedTeamStep && (
                                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-emerald-900 shadow-sm flex items-start gap-3 animate-in fade-in">
                                    <ShieldCheck size={18} className="text-emerald-600 shrink-0 mt-0.5" />
                                    <div className="space-y-0.5">
                                        <p className="text-xs font-bold text-emerald-900">
                                            Locked Temporarily for you
                                        </p>
                                        <p className="text-[11px] text-emerald-800 leading-relaxed">
                                            Other team members will see that you have this submission open, which prevents duplicate approvals.
                                        </p>
                                    </div>
                                </div>
                            )}

                            {!isPikSecondStage && (
                                <ActionButtons
                                    requestId={detail.id}
                                    onApprove={async (comments, dlvdate, step_data) => { await actionMutation.mutateAsync({ action: 'approve', comments, dlvdate, step_data }); }}
                                    onReject={async (comments) => { await actionMutation.mutateAsync({ action: 'reject', comments }); }}
                                    onRevise={async (comments) => { await actionMutation.mutateAsync({ action: 'revise', comments }); }}
                                    isLoading={actionMutation.isPending}
                                    canAction={isApprover === true && !isLockedByOther}
                                    canRevise={canRevise && !isLockedByOther}
                                    isBeforeQuotationStep={isBeforeQuotationStep}
                                    isWatcher={isWatcher}
                                    isRequestor={isRequestor}
                                    showDlvDateForm={showDlvDateForm}
                                    requiredInputs={activeStep?.required_inputs || []}
                                    approverType={activeStep?.approver_type}
                                    isDeptHeadStep={Boolean(activeStep?.name?.toLowerCase().includes('head') || activeStep?.name?.toLowerCase().includes('dept head'))}
                                    availableQuotations={availableQuotations}
                                    selectedQuotation={selectedQuotation}
                                    initialPrNumber={activeStep?.step_data?.pr_number || detail?.payload?.pr_number || ''}
                                    initialPoNumber={activeStep?.step_data?.po_number || detail?.payload?.po_number || ''}
                                    initialQuotations={Array.isArray(activeStep?.step_data?.quotation) ? activeStep.step_data.quotation : (Array.isArray(detail?.payload?.quotation) ? detail.payload.quotation : [])}
                                    allowAdhoc={Boolean(activeStep?.allow_adhoc && !activeStep?.is_adhoc)}
                                    adhocUserId={activeStep?.adhoc_user}
                                    adhocUserName={activeStep?.adhoc_user_name}
                                    workflowId={detail?.workflow}
                                />
                            )}

                            {isWatcher && (
                                <div className="rounded-xl bg-indigo-50/50 p-4 border border-indigo-100 text-sm text-indigo-700 font-medium flex gap-3">
                                    <Eye size={18} className="shrink-0" />
                                    <p>You are viewing this request as a <strong>Watcher</strong>. You have read-only access and cannot perform approval actions.</p>
                                </div>
                            )}

                            {!isApprover && detail.status === 'IN_PROGRESS' && !isWatcher && (
                                <div className="rounded-xl bg-blue-50/50 p-4 border border-blue-100 text-sm text-blue-700 font-medium flex gap-3">
                                    <Clock size={18} className="shrink-0" />
                                    <p>This request is currently with another approver. You can take action when it reaches your step.</p>
                                </div>
                            )}
                        </div>
                    </div>
                );
            })()}

            {activeStep && (
                <DelegateModal
                    isOpen={isDelegateModalOpen}
                    onClose={() => setIsDelegateModalOpen(false)}
                    onSubmit={async (new_assignee_id, comments) => {
                        await delegateMutation.mutateAsync({ new_assignee_id, comments });
                    }}
                    roleName={activeStep.role_name}
                    stepName={activeStep.name}
                    stepOrder={activeStep.step_order}
                    currentApproverName={
                        activeStep.assigned_to_name ||
                        activeStep.user_required_name ||
                        (activeStep.target_department_name ? `${activeStep.target_department_name} Team` : activeStep.role_name)
                    }
                    currentApproverEmail={activeStep.assigned_to_email || activeStep.user_required_email}
                    isLoading={delegateMutation.isPending}
                />
            )}

            <AddWatcherModal
                isOpen={isAddWatcherModalOpen}
                onClose={() => setIsAddWatcherModalOpen(false)}
                onSubmit={async (userId) => {
                    await addWatcherMutation.mutateAsync(userId);
                }}
                isLoading={addWatcherMutation.isPending}
            />

            <ConfirmationModal
                isOpen={isConfirmModalOpen}
                onClose={() => {
                    setIsConfirmModalOpen(false);
                    setWatcherToRemove(null);
                }}
                onConfirm={() => watcherToRemove && removeWatcherMutation.mutate(watcherToRemove.id)}
                title="Remove Watcher?"
                description={`Are you sure you want to remove ${watcherToRemove?.name} from this request? They will no longer receive updates.`}
                confirmText="Yes, Remove"
                isLoading={removeWatcherMutation.isPending}
                variant="danger"
            />
        </div>
    );
};
