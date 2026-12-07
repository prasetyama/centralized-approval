import React, { useState } from 'react';
import { FileText, Download, Eye, X, ExternalLink, Image as ImageIcon, Paperclip, CheckCircle2, ArrowUpDown, ArrowUp, ArrowDown } from 'lucide-react';
import { Button } from '@/components/atoms/Button';
import { formatFileSize, formatCurrency } from '@/lib/utils';
import api from '@/services/api';

export interface AttachmentItem {
    id: string;
    name: string;
    size?: number;
    type?: string;
    data?: string;
    url?: string;
    source?: string; // e.g. "Purchasing Step", "Payload"
    uploaderName?: string;
    value?: number | string;
    remark?: string;
    raw?: any;
}

interface AttachmentListProps {
    attachments: AttachmentItem[];
    title?: string;
    selectedQuotation?: any;
    compact?: boolean;
    hideActions?: boolean;
}

export const isQuotationSelected = (file: AttachmentItem, selectedQuotation?: any): boolean => {
    if (!selectedQuotation || !file) return false;

    // Support wrapped object { quotation: ..., approvedBy: ... } or direct quotation
    const target = (selectedQuotation && typeof selectedQuotation === 'object' && selectedQuotation.quotation !== undefined)
        ? selectedQuotation.quotation
        : selectedQuotation;

    if (!target) return false;

    const selectedName = typeof target === 'string'
        ? target.trim()
        : (target.name || target.filename || target.quotation_name || target.title || '').trim();

    const selectedUrl = typeof target === 'object'
        ? (target.url || target.data || target.file_path)
        : (typeof target === 'string' && (target.startsWith('http') || target.startsWith('data:') || target.startsWith('/')) ? target : null);

    if (selectedName && file.name) {
        const cleanFileName = file.name.trim().toLowerCase();
        const cleanSelName = selectedName.toLowerCase();
        if (
            cleanFileName === cleanSelName ||
            cleanFileName.includes(cleanSelName) ||
            cleanSelName.includes(cleanFileName)
        ) {
            return true;
        }
    }

    if (selectedUrl && (file.url === selectedUrl || file.data === selectedUrl)) {
        return true;
    }

    if (typeof target === 'object' && target.id && (file.id === target.id || file.id === `att-${target.id}`)) {
        return true;
    }

    return false;
};

const extractDriveFileId = (file: { url?: string; drive_file_id?: string; raw?: any }): string | null => {
    if (file.drive_file_id) return file.drive_file_id;
    if (file.raw?.drive_file_id) return file.raw.drive_file_id;
    const url = file.url || '';
    if (!url.includes('drive.google.com') && !url.includes('docs.google.com')) return null;
    const match = url.match(/\/file\/d\/([a-zA-Z0-9_-]+)/) || url.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    return match ? match[1] : null;
};

export const downloadFile = async (file: { name: string; data?: string; url?: string; type?: string; drive_file_id?: string; raw?: any }) => {
    const fileUrl = file.data || file.url;
    if (!fileUrl) return;

    if (fileUrl.startsWith('data:')) {
        try {
            const parts = fileUrl.split(';base64,');
            const contentType = parts[0].replace('data:', '') || file.type || 'application/octet-stream';
            const raw = window.atob(parts[1]);
            const rawLength = raw.length;
            const uInt8Array = new Uint8Array(rawLength);
            for (let i = 0; i < rawLength; ++i) {
                uInt8Array[i] = raw.charCodeAt(i);
            }
            const blob = new Blob([uInt8Array], { type: contentType });
            const blobUrl = URL.createObjectURL(blob);

            const a = document.createElement('a');
            a.href = blobUrl;
            a.download = file.name || 'download';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
        } catch (err) {
            console.error('Failed to download base64 file', err);
        }
        return;
    }

    const driveFileId = extractDriveFileId(file);
    if (driveFileId) {
        try {
            const blob: any = await api.get('/download-quotation/', {
                params: { file_id: driveFileId, filename: file.name || undefined },
                responseType: 'blob',
            });
            const blobUrl = URL.createObjectURL(blob instanceof Blob ? blob : new Blob([blob]));
            const a = document.createElement('a');
            a.href = blobUrl;
            a.download = file.name || 'download';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
            return;
        } catch (err) {
            console.error('Failed to direct-download from Google Drive', err);
        }
    }

    const a = document.createElement('a');
    a.href = fileUrl;
    a.download = file.name || 'download';
    a.target = '_blank';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
};

export const viewFile = (file: { name: string; data?: string; url?: string; type?: string }) => {
    const fileUrl = file.data || file.url;
    if (!fileUrl) return;

    if (fileUrl.startsWith('data:')) {
        try {
            const parts = fileUrl.split(';base64,');
            const contentType = parts[0].replace('data:', '') || file.type || 'application/octet-stream';
            const raw = window.atob(parts[1]);
            const rawLength = raw.length;
            const uInt8Array = new Uint8Array(rawLength);
            for (let i = 0; i < rawLength; ++i) {
                uInt8Array[i] = raw.charCodeAt(i);
            }
            const blob = new Blob([uInt8Array], { type: contentType });
            const blobUrl = URL.createObjectURL(blob);
            window.open(blobUrl, '_blank');
        } catch (err) {
            console.error('Failed to view base64 file', err);
        }
    } else {
        window.open(fileUrl, '_blank');
    }
};

export const AttachmentList: React.FC<AttachmentListProps> = ({
    attachments = [],
    title = 'Lampiran',
    selectedQuotation,
    compact = false,
    hideActions = false,
}) => {
    const [previewFile, setPreviewFile] = useState<AttachmentItem | null>(null);
    const [sortField, setSortField] = useState<'value' | 'remark' | null>(null);
    const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

    const handleSort = (field: 'value' | 'remark') => {
        if (sortField !== field) {
            setSortField(field);
            setSortDir('asc');
        } else if (sortDir === 'asc') {
            setSortDir('desc');
        } else {
            setSortField(null);
            setSortDir('asc');
        }
    };

    const renderSortIcon = (field: 'value' | 'remark') => {
        if (sortField !== field) return <ArrowUpDown size={12} className="text-slate-400" />;
        return sortDir === 'asc'
            ? <ArrowUp size={12} className="text-blue-600" />
            : <ArrowDown size={12} className="text-blue-600" />;
    };

    // Extract metadata if selectedQuotation has approval wrapper
    const selectedMeta = typeof selectedQuotation === 'object' && selectedQuotation !== null && selectedQuotation.quotation !== undefined
        ? selectedQuotation
        : null;

    const quotationTarget = selectedMeta ? selectedMeta.quotation : selectedQuotation;

    // Check if target is in attachments or if we need to synthesize an item
    const fileList = [...(attachments || [])];
    if (quotationTarget) {
        const hasMatch = fileList.some((f) => isQuotationSelected(f, selectedQuotation));
        if (!hasMatch) {
            const synthName = typeof quotationTarget === 'string'
                ? quotationTarget
                : (quotationTarget.name || quotationTarget.filename || 'Quotation Terpilih');
            const synthUrl = typeof quotationTarget === 'object' ? quotationTarget.url : (typeof quotationTarget === 'string' && !quotationTarget.startsWith('data:') ? quotationTarget : undefined);
            const synthData = typeof quotationTarget === 'object' ? quotationTarget.data : (typeof quotationTarget === 'string' && quotationTarget.startsWith('data:') ? quotationTarget : undefined);

            fileList.unshift({
                id: 'selected-quotation-synthetic',
                name: synthName,
                size: quotationTarget.size || 0,
                type: quotationTarget.type || 'application/pdf',
                url: synthUrl,
                data: synthData,
                value: quotationTarget.value,
                remark: quotationTarget.remark,
                source: selectedMeta?.stepName || 'Approval Step',
            });
        }
    }

    // Sort by selected field (Value / Remark) or keep selected quotation at the top by default
    const sortedAttachments = [...fileList].sort((a, b) => {
        if (sortField === 'value') {
            const aHas = a.value !== undefined && a.value !== null && String(a.value).trim() !== '' && !isNaN(Number(a.value));
            const bHas = b.value !== undefined && b.value !== null && String(b.value).trim() !== '' && !isNaN(Number(b.value));
            if (!aHas && !bHas) return 0;
            if (!aHas) return 1;
            if (!bHas) return -1;
            const diff = Number(a.value) - Number(b.value);
            return sortDir === 'asc' ? diff : -diff;
        }
        if (sortField === 'remark') {
            const aRem = (a.remark || '').trim();
            const bRem = (b.remark || '').trim();
            if (!aRem && !bRem) return 0;
            if (!aRem) return 1;
            if (!bRem) return -1;
            const cmp = aRem.localeCompare(bRem, undefined, { sensitivity: 'base' });
            return sortDir === 'asc' ? cmp : -cmp;
        }
        const aSelected = isQuotationSelected(a, selectedQuotation);
        const bSelected = isQuotationSelected(b, selectedQuotation);
        if (aSelected && !bSelected) return -1;
        if (!aSelected && bSelected) return 1;
        return 0;
    });

    if (sortedAttachments.length === 0) return null;

    const getFileIcon = (file: AttachmentItem) => {
        const type = (file.type || '').toLowerCase();
        const name = (file.name || '').toLowerCase();
        if (type.includes('image') || name.match(/\.(jpg|jpeg|png|gif|webp|svg)$/)) {
            return <ImageIcon size={compact ? 16 : 20} className="text-purple-600 shrink-0" />;
        }
        return <FileText size={compact ? 16 : 20} className="text-indigo-600 shrink-0" />;
    };

    const isImage = (file: AttachmentItem) => {
        const type = (file.type || '').toLowerCase();
        const name = (file.name || '').toLowerCase();
        const data = (file.data || '').toLowerCase();
        return (
            type.includes('image') ||
            data.startsWith('data:image/') ||
            name.match(/\.(jpg|jpeg|png|gif|webp|svg)$/)
        );
    };

    const isPdf = (file: AttachmentItem) => {
        const type = (file.type || '').toLowerCase();
        const name = (file.name || '').toLowerCase();
        const data = (file.data || '').toLowerCase();
        return (
            type.includes('pdf') ||
            data.startsWith('data:application/pdf') ||
            name.endsWith('.pdf')
        );
    };

    const handlePreview = (file: AttachmentItem) => {
        setPreviewFile(file);
    };

    const renderQuotationMeta = (file: AttachmentItem) => {
        const hasValue = file.value !== undefined && file.value !== null && String(file.value).trim() !== '';
        const hasRemark = Boolean(file.remark && String(file.remark).trim() !== '');
        if (!hasValue && !hasRemark) return null;

        const formattedVal = hasValue
            ? (!isNaN(Number(file.value)) ? formatCurrency(Number(file.value)) : String(file.value))
            : null;

        return (
            <div className="flex flex-wrap items-center gap-1.5 mt-1">
                {formattedVal && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200/80">
                        Value: {formattedVal}
                    </span>
                )}
                {hasRemark && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-medium bg-slate-100 text-slate-700 border border-slate-200/80 max-w-full truncate" title={file.remark}>
                        Remark: {file.remark}
                    </span>
                )}
            </div>
        );
    };

    return (
        <>
            <div className="space-y-3">
                {title && !compact && (
                    <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-2">
                            <Paperclip size={18} className="text-slate-500" />
                            <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider">
                                {title} ({sortedAttachments.length})
                            </h3>
                        </div>
                        {sortedAttachments.length > 1 && (
                            <div className="flex items-center gap-1.5 text-xs">
                                <span className="text-slate-400 font-medium mr-0.5">Sort:</span>
                                <button
                                    type="button"
                                    onClick={() => handleSort('value')}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-semibold transition-colors cursor-pointer ${
                                        sortField === 'value'
                                            ? 'bg-blue-50 text-blue-700 border-blue-200'
                                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                                    }`}
                                >
                                    Value {renderSortIcon('value')}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleSort('remark')}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-semibold transition-colors cursor-pointer ${
                                        sortField === 'remark'
                                            ? 'bg-blue-50 text-blue-700 border-blue-200'
                                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                                    }`}
                                >
                                    Remark {renderSortIcon('remark')}
                                </button>
                            </div>
                        )}
                    </div>
                )}

                <div className={compact ? "space-y-2 max-h-[240px] overflow-y-auto pr-1" : "space-y-2.5 max-h-[420px] overflow-y-auto pr-1"}>
                    {sortedAttachments.map((file) => {
                        const isSelected = isQuotationSelected(file, selectedQuotation);

                        if (isSelected) {
                            return (
                                <div
                                    key={file.id}
                                    className={`relative flex items-center justify-between p-3.5 rounded-xl border-2 border-emerald-500 bg-gradient-to-br from-emerald-50/90 via-emerald-50/30 to-white shadow-sm ring-2 ring-emerald-500/10 transition-all py-2 px-3 text-xs`}
                                >
                                    <div className="flex items-center gap-3.5 truncate pr-2 min-w-0">
                                        <div className="relative shrink-0">
                                            <div className="p-2 rounded-lg bg-emerald-100 text-emerald-700">
                                                {getFileIcon(file)}
                                            </div>
                                            <div className="absolute -top-1 -right-1.5 bg-emerald-600 text-white rounded-full p-0.5 shadow-xs">
                                                <CheckCircle2 size={11} className="stroke-[3]" />
                                            </div>
                                        </div>
                                        <div className="truncate min-w-0 space-y-0.5">
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <p className="font-bold text-slate-900 text-xs truncate" title={file.name}>
                                                    {file.name}
                                                </p>
                                            </div>
                                            <div className="flex items-center gap-2 text-[10px] text-slate-500 flex-wrap">
                                                {file.size ? <span>{formatFileSize(file.size)}</span> : null}
                                                {file.source ? (
                                                    <span className="bg-emerald-100/80 px-1.5 py-0.5 rounded font-medium text-emerald-800">
                                                        {file.source}
                                                    </span>
                                                ) : null}
                                                {selectedMeta?.quotation?.approved_by && (
                                                    <span className="text-emerald-700 font-medium">
                                                        • Approved by {selectedMeta.quotation.approved_by}
                                                    </span>
                                                )}
                                            </div>
                                            {renderQuotationMeta(file)}
                                        </div>
                                    </div>

                                    {!hideActions && (
                                        <div className="flex items-center gap-1.5 shrink-0">
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="sm"
                                                onClick={() => handlePreview(file)}
                                                className="h-8 px-2.5 text-xs text-emerald-700 hover:text-emerald-800 hover:bg-emerald-100 font-bold rounded-lg"
                                                title="View File"
                                            >
                                                <Eye size={14} className="mr-1" />
                                                View
                                            </Button>
                                            <Button
                                                type="button"
                                                variant="primary"
                                                size="sm"
                                                onClick={() => downloadFile(file)}
                                                className="h-8 px-2.5 text-xs text-white bg-emerald-600 hover:bg-emerald-700 font-bold rounded-lg shadow-xs"
                                                title="Download File"
                                            >
                                                <Download size={14} className="mr-1" />
                                                Download
                                            </Button>
                                        </div>
                                    )}
                                </div>
                            );
                        }

                        return (
                            <div
                                key={file.id}
                                className={`flex items-center justify-between p-3 rounded-xl bg-white border border-slate-200/80 shadow-sm hover:border-indigo-200 transition-all ${compact ? "py-2 px-3 text-xs" : ""
                                    }`}
                            >
                                <div className="flex items-center gap-3 truncate pr-2 min-w-0">
                                    {getFileIcon(file)}
                                    <div className="truncate min-w-0">
                                        <p className="font-semibold text-slate-900 text-xs truncate" title={file.name}>
                                            {file.name}
                                        </p>
                                        <div className="flex items-center gap-2 text-[10px] text-slate-400">
                                            {file.size ? <span>{formatFileSize(file.size)}</span> : null}
                                            {file.source ? (
                                                <span className="bg-slate-100 px-1.5 py-0.5 rounded font-medium text-slate-600">
                                                    {file.source}
                                                </span>
                                            ) : null}
                                        </div>
                                        {renderQuotationMeta(file)}
                                    </div>
                                </div>

                                {!hideActions && (
                                    <div className="flex items-center gap-1 shrink-0">
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="sm"
                                            onClick={() => handlePreview(file)}
                                            className="h-8 px-2.5 text-xs text-indigo-600 hover:text-indigo-700 hover:bg-indigo-50 font-bold rounded-lg"
                                            title="View File"
                                        >
                                            <Eye size={14} className="mr-1" />
                                            View
                                        </Button>
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            onClick={() => downloadFile(file)}
                                            className="h-8 px-2.5 text-xs text-slate-700 hover:bg-slate-100 font-bold rounded-lg border-slate-200"
                                            title="Download File"
                                        >
                                            <Download size={14} className="mr-1" />
                                            Download
                                        </Button>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            </div>

            {/* Preview Modal */}
            {previewFile && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 animate-in fade-in duration-200">
                    <div className="relative w-full max-w-4xl bg-white rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
                        {/* Header */}
                        <div className="flex items-center justify-between p-4 border-b border-slate-100 bg-slate-50/80">
                            <div className="flex items-center gap-3 truncate pr-4">
                                {getFileIcon(previewFile)}
                                <div className="truncate">
                                    <h4 className="font-bold text-slate-900 text-sm truncate">{previewFile.name}</h4>
                                    <p className="text-xs text-slate-500">
                                        {previewFile.size ? formatFileSize(previewFile.size) : 'File attachment'}
                                        {previewFile.source ? ` • ${previewFile.source}` : ''}
                                    </p>
                                </div>
                            </div>

                            <div className="flex items-center gap-2">
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => viewFile(previewFile)}
                                    className="text-xs font-bold gap-1 rounded-xl"
                                >
                                    <ExternalLink size={14} />
                                    Tab Baru
                                </Button>
                                <Button
                                    variant="primary"
                                    size="sm"
                                    onClick={() => downloadFile(previewFile)}
                                    className="text-xs font-bold gap-1 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white"
                                >

                                    <Download size={14} />
                                    Download
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    onClick={() => setPreviewFile(null)}
                                    className="rounded-full text-slate-400 hover:text-slate-700"
                                >
                                    <X size={20} />
                                </Button>
                            </div>
                        </div>

                        {/* Content Body */}
                        <div className="flex-1 p-6 overflow-auto bg-slate-100/50 flex items-center justify-center min-h-[400px]">
                            {isImage(previewFile) ? (
                                <img
                                    src={previewFile.data || previewFile.url}
                                    alt={previewFile.name}
                                    className="max-w-full max-h-[70vh] object-contain rounded-lg shadow-md"
                                />
                            ) : isPdf(previewFile) ? (
                                <iframe
                                    src={previewFile.data || previewFile.url}
                                    title={previewFile.name}
                                    className="w-full h-[70vh] rounded-lg border border-slate-200"
                                />
                            ) : (
                                <div className="text-center p-8 bg-white rounded-2xl shadow-sm border border-slate-200 max-w-md space-y-4">
                                    <div className="p-4 bg-indigo-50 text-indigo-600 rounded-full w-16 h-16 mx-auto flex items-center justify-center">
                                        <FileText size={32} />
                                    </div>
                                    <div>
                                        <h5 className="font-bold text-slate-900 text-base mb-1">{previewFile.name}</h5>
                                        <p className="text-xs text-slate-500">
                                            A direct preview is not available for this file type. Please open it in a new tab or download the file.
                                        </p>
                                    </div>
                                    <div className="flex justify-center gap-3 pt-2">
                                        <Button
                                            variant="outline"
                                            onClick={() => viewFile(previewFile)}
                                            className="font-bold text-xs"
                                        >
                                            <ExternalLink size={14} className="mr-1.5" />
                                            Open New Tab
                                        </Button>
                                        <Button
                                            onClick={() => downloadFile(previewFile)}
                                            className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs"
                                        >
                                            <Download size={14} className="mr-1.5" />
                                            Download File
                                        </Button>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </>
    );
};
