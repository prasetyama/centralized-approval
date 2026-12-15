import { useState, useEffect } from 'react';
import { CheckCircle2, XCircle, AlertTriangle, Paperclip, UploadCloud, FileText, Trash2, Eye, RotateCcw, UserPlus, Loader2, ExternalLink } from 'lucide-react';
import api from '@/services/api';
import { Button } from '@/components/atoms/Button';
import { Card } from '@/components/atoms/Card';
import { cn, formatCurrency } from '@/lib/utils';
import { useToast } from '@/context/ToastContext';
import { useAuth } from '@/context/AuthContext';
import { AttachmentList } from './AttachmentList';

interface QuotationFile {
    name: string;
    size: number;
    type: string;
    url: string;
    drive_file_id?: string;
    data?: string;
    value?: string;
    remark?: string;
    isExisting?: boolean;
}

const mapInitialQuotations = (list?: any[]): QuotationFile[] => {
    if (!Array.isArray(list)) return [];
    return list.map((f) => ({
        name: f.name || f.filename || 'Quotation',
        size: Number(f.size) || 0,
        type: f.type || f.content_type || '',
        url: f.url || f.file_path || '',
        drive_file_id: f.drive_file_id,
        data: f.data || f.base64,
        value: f.value != null ? String(f.value) : '',
        remark: f.remark || '',
        isExisting: true,
    }));
};

interface ActionButtonsProps {
    requestId?: number;
    onApprove: (comments: string, dlvdate?: string, step_data?: Record<string, any>) => Promise<void>;
    onReject: (comments: string) => Promise<void>;
    onRevise?: (comments: string) => Promise<void>;
    isLoading: boolean;
    canAction: boolean;
    canRevise?: boolean;
    isBeforeQuotationStep?: boolean;
    isWatcher?: boolean;
    showDlvDateForm?: boolean;
    requiredInputs?: any[];
    approverType?: string;
    isDeptHeadStep?: boolean;
    availableQuotations?: any[];
    selectedQuotation?: any;
    initialPrNumber?: string;
    initialPoNumber?: string;
    initialQuotations?: any[];
    allowAdhoc?: boolean;
    adhocUserId?: number | null;
    adhocUserName?: string | null;
    isRequestor?: boolean;
    workflowId?: number | string | null;
}

const getCleanErrorMessage = (err: any): string => {
    let rawMessage =
        err?.response?.data?.message ||
        err?.response?.data?.detail ||
        err?.response?.data?.error ||
        err?.message ||
        (typeof err === 'string' ? err : '') ||
        'Failed to process approval action';

    if (typeof rawMessage === 'object') {
        try {
            rawMessage = JSON.stringify(rawMessage);
        } catch {
            rawMessage = String(rawMessage);
        }
    }

    // Extract human-readable string inside ErrorDetail(string='...', code='...') if present
    const errorDetailMatch = rawMessage.match(/ErrorDetail\(string=['"](.*?)['"]/);
    if (errorDetailMatch && errorDetailMatch[1]) {
        return errorDetailMatch[1];
    }

    return rawMessage;
};

const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
};

const getMinDeliveryDate = (): string => {
    const date = new Date();
    date.setDate(date.getDate() + 8);
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
};

export const ActionButtons = ({
    requestId,
    onApprove,
    onReject,
    onRevise,
    isLoading,
    canAction,
    canRevise,
    isBeforeQuotationStep = false,
    isWatcher,
    showDlvDateForm,
    requiredInputs,
    approverType,
    isDeptHeadStep,
    availableQuotations,
    selectedQuotation,
    initialPrNumber = '',
    initialPoNumber = '',
    initialQuotations = [],
    allowAdhoc = false,
    adhocUserId = null,
    adhocUserName = null,
    isRequestor = false,
    workflowId = null,
}: ActionButtonsProps) => {
    const { addToast } = useToast();
    const [showModal, setShowModal] = useState<'APPROVE' | 'REJECT' | 'REVISE' | null>(null);
    const [comments, setComments] = useState('');
    const [dlvdate, setDlvdate] = useState('');
    const [poNumber, setPoNumber] = useState(initialPoNumber);
    const [prNumber, setPrNumber] = useState(initialPrNumber);
    const [quotationFiles, setQuotationFiles] = useState<QuotationFile[]>(() => mapInitialQuotations(initialQuotations));
    const [nextStepMode, setNextStepMode] = useState<'APPROVAL_QUOTATION' | 'PURCHASING_APPROVAL'>('APPROVAL_QUOTATION');
    const [uploadingQuotation, setUploadingQuotation] = useState(false);
    const [showQuotationConfirm, setShowQuotationConfirm] = useState(false);

    useEffect(() => {
        if (showModal === 'APPROVE') {
            setQuotationFiles(mapInitialQuotations(initialQuotations));
            setNextStepMode('APPROVAL_QUOTATION');
            setShowQuotationConfirm(false);
        } else {
            setShowQuotationConfirm(false);
        }
    }, [showModal]);
    const [selectedQuotId, setSelectedQuotId] = useState<string>('');
    const [useAdhoc, setUseAdhoc] = useState(false);
    const [adhocNotes, setAdhocNotes] = useState('');
    const [adhocError, setAdhocError] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [dlvDateError, setDlvDateError] = useState<string | null>(null);
    const [poError, setPoError] = useState<string | null>(null);
    const [prError, setPrError] = useState<string | null>(null);
    const [quotationError, setQuotationError] = useState<string | null>(null);
    const [quotationSelectionError, setQuotationSelectionError] = useState<string | null>(null);

    const { user } = useAuth();

    const isPurchasingStep = approverType === 'PURCH_DEPT_HEAD';
    const isDeptHead = isDeptHeadStep || requiredInputs?.length === 0;

    const requiresPr = requiredInputs?.some((i: any) => {
        const key = typeof i === 'string' ? i : i?.key;
        return key === 'pr_number';
    });

    // 1. Hilangkan requiredinput requiresPo pada step purchasing
    const requiresPo = !isPurchasingStep && !isDeptHead && requiredInputs?.some((i: any) => (typeof i === 'string' ? i : i.key) === 'po_number');

    // 2. Ketika sampe step purchasing head / dept head, tidak perlu lagi membaca required inputs
    const requiresQuotation = !isDeptHead && requiredInputs?.some((i: any) => (typeof i === 'string' ? i : i.key) === 'quotation');
    const hideNextStepApproval = Number(workflowId) === 11;

    // 3. Approval quotation (pemilihan quotation dari yang diunggah purchasing)
    const requiresApprovalQuotation = requiredInputs?.some((i: any) => {
        const key = typeof i === 'string' ? i : i?.key;
        return key === 'approval_quotation' || key === 'selected_quotation';
    });

    const isRemarkMandatory = showModal === 'REVISE' || showModal === 'REJECT' || (showModal === 'APPROVE' && Boolean(requiresApprovalQuotation));

    const handlePreviewQuotation = (quot: any) => {
        const target = quot.url || quot.data;
        if (!target) return;
        if (typeof target === 'string') {
            if (target.startsWith('data:')) {
                const win = window.open();
                if (win) {
                    win.document.write(`<iframe src="${target}" frameborder="0" style="border:0; top:0px; left:0px; bottom:0px; right:0px; width:100%; height:100%;" allowfullscreen></iframe>`);
                }
            } else {
                window.open(target, '_blank', 'noopener,noreferrer');
            }
        }
    };

    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        if (!e.target.files || e.target.files.length === 0) return;
        const filesArray = Array.from(e.target.files);
        e.target.value = '';

        setUploadingQuotation(true);
        setQuotationError(null);
        try {
            for (const file of filesArray) {
                const formData = new FormData();
                formData.append('file', file);
                if (requestId) {
                    formData.append('request_id', String(requestId));
                }
                const res: any = await api.post('/upload-quotation/', formData, {
                    headers: { 'Content-Type': 'multipart/form-data' },
                });
                const uploaded = res?.url ? res : res?.data;
                if (!uploaded?.url) {
                    throw new Error('Drive URL tidak ditemukan pada response upload.');
                }
                setQuotationFiles((prev) => [
                    ...prev,
                    {
                        name: uploaded.name || file.name,
                        size: Number(uploaded.size ?? file.size) || 0,
                        type: uploaded.type || file.type,
                        url: uploaded.url,
                        drive_file_id: uploaded.drive_file_id,
                        value: '',
                        remark: '',
                    },
                ]);
            }
        } catch (err: any) {
            const msg = getCleanErrorMessage(err);
            setQuotationError(msg);
            addToast(msg, 'error');
        } finally {
            setUploadingQuotation(false);
        }
    };

    const handleRemoveFile = (indexToRemove: number) => {
        const target = quotationFiles[indexToRemove];
        setQuotationFiles((prev) => prev.filter((_, idx) => idx !== indexToRemove));
        if (target?.drive_file_id && !target.isExisting) {
            api.delete('/upload-quotation/', { params: { file_id: target.drive_file_id } }).catch(() => { });
        }
    };

    const handleQuotationFieldChange = (index: number, field: 'value' | 'remark', val: string) => {
        setQuotationFiles((prev) =>
            prev.map((item, idx) => (idx === index ? { ...item, [field]: val } : item))
        );
        if (field === 'value' && quotationError && val.trim()) {
            setQuotationError(null);
        }
    };

    const handleAction = async (confirmed = false) => {
        if (!showModal) return;

        let hasError = false;

        const minDeliveryDate = getMinDeliveryDate();

        if (showModal === 'APPROVE' && showDlvDateForm) {
            if (!dlvdate.trim()) {
                setDlvDateError('Delivery Date is required for urgent orders');
                hasError = true;
            } else if (dlvdate < minDeliveryDate) {
                setDlvDateError(`Delivery Date minimal H+8 dari hari ini (${minDeliveryDate})`);
                hasError = true;
            }
        }

        if (showModal === 'APPROVE') {
            if (requiresApprovalQuotation && !comments.trim()) {
                setError('Remark is required');
                hasError = true;
            }
            if (requiresPr && !prNumber.trim()) {
                setPrError('PR Number is required');
                hasError = true;
            }
            if (requiresPo && !poNumber.trim()) {
                setPoError('PO Number is required');
                hasError = true;
            }
            if (requiresQuotation) {
                if (quotationFiles.length === 0) {
                    setQuotationError('Quotation attachment is required (minimum 1 file)');
                    hasError = true;
                } else if (quotationFiles.some((f) => !f.value?.trim() || isNaN(Number(f.value)) || Number(f.value) <= 0)) {
                    setQuotationError('Valid value (> 0) is required for each quotation');
                    hasError = true;
                }
            }
            if (requiresApprovalQuotation) {
                const effectiveId = selectedQuotId || (availableQuotations?.length === 1 ? availableQuotations[0].id : '');
                if (!effectiveId) {
                    setQuotationSelectionError('Please select an approved quotation');
                    hasError = true;
                }
            }
            if (allowAdhoc && useAdhoc && !adhocUserId) {
                setAdhocError('Ad-Hoc User is not determined');
                hasError = true;
            }
        }

        if (hasError) return;

        if (showModal === 'APPROVE' && requiresQuotation && !confirmed) {
            setShowQuotationConfirm(true);
            return;
        }

        try {
            setError(null);
            setDlvDateError(null);
            setPoError(null);
            setPrError(null);
            setQuotationError(null);
            setQuotationSelectionError(null);
            setAdhocError(null);

            const stepData: Record<string, any> = {};
            if (requiresPr && prNumber.trim()) stepData.pr_number = prNumber.trim();
            if (requiresPo && poNumber.trim()) stepData.po_number = poNumber.trim();
            if (requiresQuotation && !hideNextStepApproval) {
                stepData.next_step_mode = nextStepMode;
            }
            if (requiresQuotation && quotationFiles.length > 0) {
                stepData.quotation = quotationFiles.map((f) => ({
                    name: f.name,
                    size: f.size,
                    type: f.type,
                    url: f.url,
                    drive_file_id: f.drive_file_id,
                    ...(f.data && !f.url ? { data: f.data } : {}),
                    value: f.value ? Number(f.value) : undefined,
                    remark: f.remark?.trim() || '',
                }));
            }
            if (allowAdhoc && useAdhoc && adhocUserId) {
                stepData.use_adhoc = true;
                stepData.adhoc_approver_id = Number(adhocUserId);
                if (adhocNotes.trim()) {
                    stepData.adhoc_notes = adhocNotes.trim();
                }
            }
            if (requiresApprovalQuotation) {
                const effectiveId = selectedQuotId || (availableQuotations?.length === 1 ? availableQuotations[0].id : '');
                const chosen = availableQuotations?.find((q: any) => String(q.id) === String(effectiveId)) || (availableQuotations?.length === 1 ? availableQuotations[0] : null);
                if (chosen) {
                    stepData.approval_quotation = {
                        ...(chosen.raw || {
                            name: chosen.name,
                            size: chosen.size,
                            type: chosen.type,
                            url: chosen.url,
                            data: chosen.data,
                        }),
                        approved_by: user?.name || user?.username || user?.email,
                    };
                }
            }

            if (showModal === 'APPROVE') {
                await onApprove(
                    comments,
                    showDlvDateForm ? dlvdate : undefined,
                    Object.keys(stepData).length > 0 ? stepData : undefined
                );
                addToast('Approval request submitted successfully', 'success');
            } else if (showModal === 'REJECT') {
                if (!comments.trim()) {
                    setError('Rejection reason is required');
                    return;
                }
                await onReject(comments.trim());
                addToast('Approval request submitted successfully', 'success');
            } else if (showModal === 'REVISE') {
                if (!comments.trim()) {
                    setError('Revision reason is required');
                    return;
                }
                if (onRevise) {
                    await onRevise(comments.trim());
                    addToast(
                        isBeforeQuotationStep
                            ? 'Request is successfully returned to the requestor for revision'
                            : 'Request is successfully returned to the quotation upload step for revision',
                        'success'
                    );
                }
            }

            setShowQuotationConfirm(false);
            setShowModal(null);
            setComments('');
            setDlvdate('');
            setPoNumber('');
            setPrNumber('');
            setQuotationFiles([]);
            setSelectedQuotId('');
            setUseAdhoc(false);
            setAdhocNotes('');
            setAdhocError(null);
        } catch (err: any) {
            setShowQuotationConfirm(false);
            const errorMessage = getCleanErrorMessage(err);
            addToast(errorMessage, 'error');
        }
    };

    if (!canAction || isWatcher) return null;

    return (
        <div className="flex gap-4">
            <Button
                variant="primary"
                className="flex-1 bg-emerald-600 hover:bg-emerald-700 shadow-emerald-100"
                onClick={() => {
                    if (initialPrNumber && !prNumber) setPrNumber(initialPrNumber);
                    if (initialPoNumber && !poNumber) setPoNumber(initialPoNumber);
                    setShowModal('APPROVE');
                }}
                loading={isLoading}
            >
                <CheckCircle2 size={18} className="mr-2" /> Approve
            </Button>
            {canRevise && (
                <Button
                    variant="outline"
                    className="flex-1 border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 shadow-sm"
                    onClick={() => setShowModal('REVISE')}
                    loading={isLoading}
                >
                    <RotateCcw size={18} className="mr-2 text-amber-600" /> Revise
                </Button>
            )}
            <Button
                variant="danger"
                className="flex-1"
                onClick={() => setShowModal('REJECT')}
                loading={isLoading}
            >
                <XCircle size={18} className="mr-2" /> Reject
            </Button>

            {showModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-[2px] p-4 animate-in fade-in duration-200">
                    <Card className={cn(
                        "w-full shadow-2xl animate-in zoom-in-95 duration-200 max-h-[90vh] overflow-y-auto",
                        (requiresQuotation || requiresApprovalQuotation) ? "max-w-lg" : "max-w-md"
                    )}>
                        <div className="p-6 space-y-4">
                            <div className="flex items-center gap-3">
                                <div className={cn(
                                    "p-2 rounded-lg",
                                    showModal === 'APPROVE' ? "bg-emerald-50 text-emerald-600" :
                                        showModal === 'REJECT' ? "bg-red-50 text-red-600" : "bg-amber-50 text-amber-600"
                                )}>
                                    {showModal === 'APPROVE' ? <CheckCircle2 size={24} /> :
                                        showModal === 'REJECT' ? <XCircle size={24} /> : <RotateCcw size={24} />}
                                </div>
                                <h3 className="text-xl font-bold text-slate-900">
                                    {showModal === 'APPROVE' ? 'Approve Request' :
                                        showModal === 'REJECT' ? 'Reject Request' : 'Request Revision'}
                                </h3>
                            </div>

                            <p className="text-sm text-slate-500 font-medium leading-relaxed">
                                {showModal === 'REVISE'
                                    ? (isBeforeQuotationStep
                                        ? 'The submission will be returned to the requestor so that the submission form can be revised and adjusted.'
                                        : 'The submission will be returned to the quotation upload step so that the quotation can be updated.')
                                    : `You are about to ${showModal.toLowerCase()} this request. Please provide any required information or comments.`}
                            </p>

                            {showModal === 'APPROVE' && requiresPr && (
                                <div className="space-y-1">
                                    <div className="flex justify-between items-center">
                                        <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                                            PR Number <span className="text-red-500">*</span>
                                        </label>
                                        {prError && <span className="text-[10px] font-bold text-red-500 uppercase">{prError}</span>}
                                    </div>
                                    <input
                                        type="text"
                                        placeholder="Example: PR-2026/09/00042 or PR/IT/2026/001"
                                        className={cn(
                                            "w-full rounded-xl border p-3 text-sm transition-all focus:outline-none focus:ring-4",
                                            prError ? "border-red-300 bg-red-50/30" : "border-slate-200 bg-slate-50 focus:bg-white"
                                        )}
                                        value={prNumber}
                                        onChange={(e) => {
                                            setPrNumber(e.target.value);
                                            if (e.target.value.trim()) setPrError(null);
                                        }}
                                    />
                                </div>
                            )}

                            {showModal === 'APPROVE' && requiresPo && (
                                <div className="space-y-1">
                                    <div className="flex justify-between items-center">
                                        <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                                            PO Number <span className="text-red-500">*</span>
                                        </label>
                                        {poError && <span className="text-[10px] font-bold text-red-500 uppercase">{poError}</span>}
                                    </div>
                                    <input
                                        type="text"
                                        placeholder="Example: PO-2026/09/00142"
                                        className={cn(
                                            "w-full rounded-xl border p-3 text-sm transition-all focus:outline-none focus:ring-4",
                                            poError ? "border-red-300 bg-red-50/30" : "border-slate-200 bg-slate-50 focus:bg-white"
                                        )}
                                        value={poNumber}
                                        onChange={(e) => {
                                            setPoNumber(e.target.value);
                                            if (e.target.value.trim()) setPoError(null);
                                        }}
                                    />
                                </div>
                            )}

                            {showModal === 'APPROVE' && requiresQuotation && (
                                <div className="space-y-3">
                                    {/* 1. Attachment Quotation (Mandatory) */}
                                    <div className="space-y-3">
                                        <div className="flex justify-between items-center">
                                            <label className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                                                <Paperclip size={14} className="text-indigo-600" />
                                                Attachment Quotation <span className="text-red-500">*</span>
                                            </label>
                                            {quotationError && <span className="text-[10px] font-bold text-red-500 uppercase">{quotationError}</span>}
                                        </div>

                                        {/* Upload Trigger Area */}
                                        <label className={cn(
                                            "border-2 border-dashed border-slate-200 hover:border-indigo-400 bg-slate-50/50 hover:bg-indigo-50/20 rounded-xl p-4 flex flex-col items-center justify-center transition-all",
                                            uploadingQuotation ? "opacity-60 cursor-wait pointer-events-none" : "cursor-pointer"
                                        )}>
                                            {uploadingQuotation ? (
                                                <Loader2 size={28} className="text-indigo-500 mb-1 animate-spin" />
                                            ) : (
                                                <UploadCloud size={28} className="text-indigo-500 mb-1" />
                                            )}
                                            <span className="text-xs font-semibold text-slate-700">
                                                {uploadingQuotation ? 'Uploading attachment' : 'Upload Attachment'}
                                            </span>
                                            <span className="text-[11px] text-slate-400 mt-0.5">Can upload multiple files (PDF, Image, Doc, etc)</span>
                                            <input
                                                type="file"
                                                multiple
                                                disabled={uploadingQuotation}
                                                className="hidden"
                                                onChange={handleFileChange}
                                            />
                                        </label>

                                        {/* Attached Files List */}
                                        {quotationFiles.length > 0 && (
                                            <div className="space-y-2.5 max-h-64 overflow-y-auto pt-1 pr-0.5">
                                                {quotationFiles.map((file, idx) => (
                                                    <div key={idx} className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
                                                        <div className="flex items-center justify-between gap-2">
                                                            <div className="flex items-center gap-2 truncate">
                                                                <FileText size={16} className="text-indigo-600 shrink-0" />
                                                                <span className="font-semibold text-slate-800 truncate">{file.name}</span>
                                                                <span className="text-[10px] text-slate-400 shrink-0">({formatFileSize(file.size)})</span>
                                                                {file.url && (
                                                                    <a
                                                                        href={file.url}
                                                                        target="_blank"
                                                                        rel="noopener noreferrer"
                                                                        className="inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-600 hover:underline shrink-0"
                                                                        title="Open in Google Drive"
                                                                    >
                                                                        <ExternalLink size={12} />
                                                                        Drive
                                                                    </a>
                                                                )}
                                                            </div>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleRemoveFile(idx)}
                                                                className="text-slate-400 hover:text-red-600 transition-colors p-1 rounded hover:bg-slate-200 shrink-0"
                                                                title="Hapus file"
                                                            >
                                                                <Trash2 size={14} />
                                                            </button>
                                                        </div>

                                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                                            <div>
                                                                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                                                                    Value <span className="text-red-500">*</span>
                                                                </label>
                                                                <input
                                                                    type="number"
                                                                    min="0"
                                                                    step="any"
                                                                    placeholder="e.g. 15000000"
                                                                    value={file.value ?? ''}
                                                                    onChange={(e) => handleQuotationFieldChange(idx, 'value', e.target.value)}
                                                                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                                                />
                                                            </div>
                                                            <div>
                                                                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                                                                    Remark
                                                                </label>
                                                                <input
                                                                    type="text"
                                                                    placeholder="Vendor / notes..."
                                                                    value={file.remark ?? ''}
                                                                    onChange={(e) => handleQuotationFieldChange(idx, 'remark', e.target.value)}
                                                                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                                                />
                                                            </div>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>

                                    {/* 2. Next Step Approval Dropdown */}
                                    {!hideNextStepApproval && (
                                        <div className="space-y-1.5">
                                            <label className="text-xs font-bold text-slate-700 uppercase tracking-wider block">
                                                Next Step Approval <span className="text-red-500">*</span>
                                            </label>
                                            <select
                                                value={nextStepMode}
                                                onChange={(e) => {
                                                    const val = e.target.value as 'APPROVAL_QUOTATION' | 'PURCHASING_APPROVAL';
                                                    setNextStepMode(val);
                                                }}
                                                className="w-full rounded-xl border border-slate-200 bg-slate-50 focus:bg-white p-3 text-sm font-medium text-slate-800 transition-all focus:outline-none focus:ring-4 focus:ring-indigo-100"
                                            >
                                                <option value="APPROVAL_QUOTATION">
                                                    Approval Quotation
                                                </option>
                                                <option value="PURCHASING_APPROVAL">
                                                    Purchasing Approval
                                                </option>
                                            </select>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Selection of quotation by 1st approval in org structure */}
                            {showModal === 'APPROVE' && requiresApprovalQuotation && (
                                <div className="space-y-3">
                                    <div className="flex justify-between items-center">
                                        {quotationSelectionError && (
                                            <span className="text-[10px] font-bold text-red-500 uppercase animate-pulse">{quotationSelectionError}</span>
                                        )}
                                    </div>

                                    {availableQuotations && availableQuotations.length > 0 ? (
                                        <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                                            {availableQuotations.map((quot: any, idx: number) => {
                                                const isSelected = String(selectedQuotId || (availableQuotations.length === 1 ? quot.id : '')) === String(quot.id);
                                                return (
                                                    <div
                                                        key={quot.id || idx}
                                                        onClick={() => {
                                                            setSelectedQuotId(String(quot.id));
                                                            if (quotationSelectionError) setQuotationSelectionError(null);
                                                        }}
                                                        className={cn(
                                                            "flex items-center justify-between p-3 rounded-xl border-2 cursor-pointer transition-all",
                                                            isSelected
                                                                ? "border-emerald-500 bg-emerald-50/50 shadow-sm ring-1 ring-emerald-400"
                                                                : "border-slate-200 hover:border-slate-300 bg-slate-50/50 hover:bg-slate-50"
                                                        )}
                                                    >
                                                        <div className="flex items-center gap-3 truncate pr-2">
                                                            <div className={cn(
                                                                "w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors",
                                                                isSelected ? "border-emerald-600 bg-emerald-600" : "border-slate-300 bg-white"
                                                            )}
                                                            >
                                                                {isSelected && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                                                            </div>
                                                            <div className="truncate space-y-0.5">
                                                                <div className="flex items-center gap-2 flex-wrap">
                                                                    <p className="text-xs font-bold text-slate-800 truncate">{quot.name}</p>
                                                                    {quot.value !== undefined && quot.value !== null && String(quot.value).trim() !== '' && (
                                                                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200 shrink-0">
                                                                            {!isNaN(Number(quot.value)) ? formatCurrency(Number(quot.value)) : quot.value}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                <p className="text-[11px] text-slate-400">
                                                                    {quot.size ? formatFileSize(quot.size) : 'Berkas Penawaran'} {quot.source ? `• ${quot.source}` : ''}
                                                                </p>
                                                                {quot.remark && (
                                                                    <p className="text-[11px] text-slate-600 truncate" title={quot.remark}>
                                                                        Remark: {quot.remark}
                                                                    </p>
                                                                )}
                                                            </div>
                                                        </div>
                                                        {!isRequestor && (quot.url || quot.data) && (
                                                            <button
                                                                type="button"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    handlePreviewQuotation(quot);
                                                                }}
                                                                className="text-xs font-semibold text-blue-600 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 px-2.5 py-1 rounded-lg shrink-0 transition-colors flex items-center gap-1"
                                                            >
                                                                <Eye size={12} /> Open
                                                            </button>
                                                        )}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    ) : (
                                        <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50 text-amber-800 text-xs space-y-1">
                                            <p className="font-bold flex items-center gap-1.5">
                                                <AlertTriangle size={14} className="text-amber-600" />
                                                No Attachment Found
                                            </p>
                                            <p className="text-amber-700">
                                                No attachment found in the previous step.
                                            </p>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Summary note for subsequent approvers when quotation is already chosen */}
                            {showModal === 'APPROVE' && !requiresApprovalQuotation && selectedQuotation && (
                                <div className="p-3 bg-emerald-50/60 border border-emerald-200 rounded-xl text-xs space-y-1.5">
                                    <div className="flex flex-col gap-1">
                                        <span className="font-bold text-emerald-800 flex items-center gap-1.5 uppercase tracking-wide text-[10px]">
                                            <CheckCircle2 size={13} className="text-emerald-600" />
                                            Selected Quotation
                                        </span>
                                        {(selectedQuotation.url || selectedQuotation.quotation) && (
                                            <AttachmentList
                                                compact
                                                hideActions={isRequestor}
                                                attachments={[
                                                    {
                                                        id: `selected-att-1`,
                                                        name: selectedQuotation.quotation.name,
                                                        size: selectedQuotation.quotation.size,
                                                        type: selectedQuotation.quotation.type,
                                                        data: selectedQuotation.quotation.data,
                                                        value: selectedQuotation.quotation.value,
                                                        remark: selectedQuotation.quotation.remark,
                                                    }
                                                ]}
                                                selectedQuotation={selectedQuotation.quotation}
                                            />
                                        )}
                                    </div>
                                </div>
                            )}

                            {showModal === 'APPROVE' && showDlvDateForm && (() => {
                                const minDeliveryDate = getMinDeliveryDate();
                                return (
                                    <div className="space-y-2">
                                        <div className="flex justify-between items-center">
                                            <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                                                Delivery Date (Tanggal Pengiriman) <span className="text-red-500">*</span>
                                            </label>
                                            {dlvDateError && <span className="text-[10px] font-bold text-red-500 uppercase animate-pulse">{dlvDateError}</span>}
                                        </div>
                                        <input
                                            type="date"
                                            min={minDeliveryDate}
                                            className={cn(
                                                "w-full rounded-xl border p-3 text-sm transition-all focus:outline-none focus:ring-4",
                                                dlvDateError
                                                    ? "border-red-200 bg-red-50/30 focus:ring-red-100"
                                                    : "border-slate-200 bg-slate-50 focus:bg-white focus:ring-blue-100"
                                            )}
                                            value={dlvdate}
                                            onChange={(e) => {
                                                const val = e.target.value;
                                                setDlvdate(val);
                                                if (!val.trim()) {
                                                    setDlvDateError('Delivery Date is required for urgent orders');
                                                } else if (val < minDeliveryDate) {
                                                    setDlvDateError(`Delivery Date minimal H+8 dari hari ini (${minDeliveryDate})`);
                                                } else {
                                                    setDlvDateError(null);
                                                }
                                            }}
                                        />
                                    </div>
                                );
                            })()}

                            {showModal === 'APPROVE' && allowAdhoc && (
                                <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3.5 space-y-3">
                                    <label className="flex items-center gap-2.5 cursor-pointer select-none">
                                        <input
                                            type="checkbox"
                                            checked={useAdhoc}
                                            onChange={(e) => {
                                                setUseAdhoc(e.target.checked);
                                                if (!e.target.checked) {
                                                    setAdhocNotes('');
                                                    setAdhocError(null);
                                                }
                                            }}
                                            className="h-4 w-4 rounded border-indigo-300 text-indigo-600 focus:ring-indigo-500"
                                        />
                                        <span className="text-xs font-bold text-indigo-900 flex items-center gap-1.5">
                                            <UserPlus size={14} className="text-indigo-600" />
                                            Add Ad-Hoc Approval (Optional)
                                        </span>
                                    </label>

                                    {useAdhoc && (
                                        <div className="space-y-2.5 pt-1 border-t border-indigo-100">
                                            <div className="space-y-1">
                                                <div className="flex justify-between items-center">
                                                    <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                                                        Ad-Hoc Approver
                                                    </label>
                                                    {adhocError && (
                                                        <span className="text-[10px] font-bold text-red-500 uppercase">{adhocError}</span>
                                                    )}
                                                </div>
                                                <div
                                                    className={cn(
                                                        "w-full rounded-xl border p-2.5 text-xs font-semibold bg-slate-100 text-slate-700",
                                                        adhocError || !adhocUserId ? "border-red-300 text-red-600" : "border-slate-200"
                                                    )}
                                                >
                                                    {adhocUserName || 'Not determined'}
                                                </div>
                                            </div>

                                            <div className="space-y-1">
                                                <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                                                    Ad-Hoc Instruction (Optional)
                                                </label>
                                                <input
                                                    type="text"
                                                    placeholder="Example: Please verify the final negotiated price"
                                                    value={adhocNotes}
                                                    onChange={(e) => setAdhocNotes(e.target.value)}
                                                    className="w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-200"
                                                />
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}

                            <div className="space-y-2">
                                <div className="flex justify-between items-center">
                                    <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                                        {showModal === 'REVISE' ? (
                                            <>Revision Reason <span className="text-red-500">*</span></>
                                        ) : (
                                            <>Remark {isRemarkMandatory && <span className="text-red-500">*</span>}</>
                                        )}
                                    </label>
                                    {error && <span className="text-[10px] font-bold text-red-500 uppercase animate-pulse">{error}</span>}
                                </div>
                                <textarea
                                    className={cn(
                                        "w-full min-h-[120px] rounded-xl border p-4 text-sm transition-all placeholder:text-slate-400 focus:outline-none focus:ring-4",
                                        error
                                            ? "border-red-200 bg-red-50/30 focus:bg-white focus:ring-red-100 placeholder:text-red-300"
                                            : "border-slate-200 bg-slate-50 focus:bg-white focus:ring-blue-100"
                                    )}
                                    placeholder={
                                        showModal === 'REVISE'
                                            ? (isBeforeQuotationStep
                                                ? "Explain why this submission needs to be revised by the requestor..."
                                                : "Explain why this quotation / submission needs to be revised...")
                                            : "Type your feedback here..."
                                    }
                                    value={comments}
                                    onChange={(e) => {
                                        setComments(e.target.value);
                                        if (e.target.value.trim()) setError(null);
                                    }}
                                    autoFocus
                                />
                            </div>

                            <div className="flex gap-3 pt-2">
                                <Button
                                    variant="ghost"
                                    className="flex-1"
                                    onClick={() => {
                                        setShowQuotationConfirm(false);
                                        setShowModal(null);
                                        setError(null);
                                        setDlvDateError(null);
                                        setPoError(null);
                                        setPrError(null);
                                        setQuotationError(null);
                                        setQuotationSelectionError(null);
                                    }}
                                >
                                    Cancel
                                </Button>
                                <Button
                                    variant={showModal === 'APPROVE' ? 'primary' : showModal === 'REJECT' ? 'danger' : 'outline'}
                                    className={cn(
                                        "flex-1",
                                        showModal === 'APPROVE' && "bg-emerald-600 hover:bg-emerald-700",
                                        showModal === 'REVISE' && "bg-amber-600 hover:bg-amber-700 text-white border-transparent shadow-sm",
                                    )}
                                    onClick={() => handleAction(false)}
                                    loading={isLoading || uploadingQuotation}
                                    disabled={uploadingQuotation}
                                >
                                    {showModal === 'REVISE' ? 'Submit Revision' : `Confirm ${showModal?.toLowerCase()}`}
                                </Button>
                            </div>
                        </div>
                    </Card>
                </div>
            )}

            {showModal === 'APPROVE' && requiresQuotation && showQuotationConfirm && (
                <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 animate-in fade-in duration-150">
                    <Card className="w-full max-w-md shadow-2xl border-slate-200">
                        <div className="p-6 space-y-4">
                            <div className="flex items-start gap-3">
                                <div className="p-2.5 rounded-full bg-amber-100 text-amber-600 shrink-0">
                                    <AlertTriangle size={20} />
                                </div>
                                <div>
                                    <h3 className="text-lg font-bold text-slate-900">
                                        Confirmation
                                    </h3>
                                    <p className="text-sm text-slate-500 mt-1">
                                        {hideNextStepApproval
                                            ? 'Please make sure the quotation data is correct before proceeding.'
                                            : 'Please make sure the quotation data and the next step selection are correct before proceeding.'}
                                    </p>
                                </div>
                            </div>

                            <div className="flex gap-3 pt-1">
                                <Button
                                    variant="ghost"
                                    className="flex-1"
                                    disabled={isLoading}
                                    onClick={() => setShowQuotationConfirm(false)}
                                >
                                    Cancel
                                </Button>
                                <Button
                                    variant="primary"
                                    className="flex-1 bg-emerald-600 hover:bg-emerald-700"
                                    loading={isLoading}
                                    onClick={() => handleAction(true)}
                                >
                                    Submit
                                </Button>
                            </div>
                        </div>
                    </Card>
                </div>
            )}
        </div>
    );
};
