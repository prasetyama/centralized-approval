import React, { useState, useRef, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2, ArrowUp, ArrowDown, Save, X, Tag, XCircle, Search, Loader2, User as UserIcon } from 'lucide-react';
import api from '@/services/api';
import { Card } from '@/components/atoms/Card';
import { Button } from '@/components/atoms/Button';
import { Input } from '@/components/atoms/Input';
import { Select } from '@/components/atoms/Select';
import { Textarea } from '@/components/atoms/Textarea';
import { CriteriaRuleBuilder } from '@/components/molecules/CriteriaRuleBuilder';

/** Komponen pencarian user berdasarkan keyword tanpa pre-load data di awal */
const UserSearchSelect: React.FC<{
    label: string;
    value?: number | null;
    selectedName?: string | null;
    onChange: (userId: number | null, userName: string) => void;
    placeholder?: string;
    required?: boolean;
}> = ({ label, value, selectedName, onChange, placeholder = 'Cari nama / username...', required = false }) => {
    const [keyword, setKeyword] = useState('');
    const [debouncedKeyword, setDebouncedKeyword] = useState('');
    const [isOpen, setIsOpen] = useState(false);
    const [localLabel, setLocalLabel] = useState<string>('');
    const containerRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedKeyword(keyword.trim());
        }, 300);
        return () => clearTimeout(timer);
    }, [keyword]);

    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
                setIsOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const { data: searchData, isFetching } = useQuery<any>({
        queryKey: ['admin-users-keyword', debouncedKeyword],
        queryFn: () => api.get(`/admin/users?search=${encodeURIComponent(debouncedKeyword)}`),
        enabled: isOpen && debouncedKeyword.length > 0,
    });

    const results = (searchData as any)?.results || (Array.isArray(searchData) ? searchData : []);
    const displayLabel = selectedName || localLabel || (value ? `User #${value}` : '');

    return (
        <div ref={containerRef} className="w-full space-y-1.5 relative">
            <label className="text-sm font-medium text-slate-700 block">
                {label} {required && <span className="text-red-500">*</span>}
            </label>

            {value && !isOpen ? (
                <div className="flex h-10 w-full items-center justify-between rounded-md border border-slate-200 bg-white px-3 py-2 text-sm">
                    <button
                        type="button"
                        onClick={() => {
                            setIsOpen(true);
                            setTimeout(() => inputRef.current?.focus(), 0);
                        }}
                        className="flex items-center gap-2 text-left flex-1 truncate text-slate-800 font-medium hover:text-blue-600"
                        title="Klik untuk mengganti user"
                    >
                        <UserIcon size={14} className="text-slate-400 shrink-0" />
                        <span className="truncate">{displayLabel}</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            setLocalLabel('');
                            setKeyword('');
                            onChange(null, '');
                        }}
                        className="ml-2 text-slate-400 hover:text-red-500 transition-colors"
                        title="Hapus pilihan"
                    >
                        <X size={14} />
                    </button>
                </div>
            ) : (
                <div className="relative">
                    <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                    <input
                        ref={inputRef}
                        type="text"
                        value={keyword}
                        onFocus={() => setIsOpen(true)}
                        onChange={(e) => {
                            setKeyword(e.target.value);
                            setIsOpen(true);
                        }}
                        placeholder={value ? displayLabel : placeholder}
                        className="flex h-10 w-full rounded-md border border-slate-200 bg-white pl-9 pr-8 py-2 text-sm ring-offset-white placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 transition-all"
                    />
                    {isFetching ? (
                        <Loader2 size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 animate-spin text-blue-500" />
                    ) : (keyword || value) ? (
                        <button
                            type="button"
                            onClick={() => {
                                if (keyword) {
                                    setKeyword('');
                                } else {
                                    setIsOpen(false);
                                }
                            }}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                        >
                            <X size={14} />
                        </button>
                    ) : null}
                </div>
            )}

            {required && (
                <input
                    type="text"
                    value={value || ''}
                    onChange={() => {}}
                    required
                    tabIndex={-1}
                    className="sr-only"
                />
            )}

            {isOpen && keyword.trim().length > 0 && (
                <div className="absolute z-50 mt-1 w-full rounded-lg border border-slate-200 bg-white shadow-lg max-h-56 overflow-y-auto">
                    {isFetching ? (
                        <div className="flex items-center gap-2 px-3 py-3 text-xs text-slate-500">
                            <Loader2 size={14} className="animate-spin text-blue-500" />
                            Mencari user...
                        </div>
                    ) : results.length === 0 ? (
                        <div className="px-3 py-3 text-xs text-slate-400 italic">
                            Tidak ada user ditemukan untuk "{keyword}"
                        </div>
                    ) : (
                        results.map((u: any) => {
                            const fullName = `${u.first_name || ''} ${u.last_name || ''}`.trim() || u.username;
                            return (
                                <button
                                    key={u.id}
                                    type="button"
                                    onClick={() => {
                                        setLocalLabel(fullName);
                                        onChange(u.id, fullName);
                                        setKeyword('');
                                        setIsOpen(false);
                                    }}
                                    className="w-full text-left px-3 py-2 text-xs hover:bg-blue-50 transition-colors border-b border-slate-50 last:border-b-0 flex flex-col"
                                >
                                    <span className="font-bold text-slate-800">{fullName}</span>
                                    <span className="text-[11px] text-slate-400">
                                        @{u.username}{u.department ? ` • ${u.department}` : ''}
                                    </span>
                                </button>
                            );
                        })
                    )}
                </div>
            )}
        </div>
    );
};

/** Preset pilihan required_inputs yang umum digunakan */
const PRESET_REQUIRED_INPUTS: { key: string; label: string }[] = [
    { key: 'pr_number', label: 'PR Number' },
    { key: 'quotation', label: 'Quotation (Upload File)' },
    { key: 'approval_quotation', label: 'Approval Quotation (Pilih Penawaran)' },
    { key: 'delivery_date', label: 'Delivery Date' },
    { key: 'invoice_number', label: 'Invoice Number' },
    { key: 'receipt_number', label: 'Receipt Number' },
    { key: 'budget_code', label: 'Budget Code' },
];

/** Editor tag untuk required_inputs */
const RequiredInputsEditor: React.FC<{
    value: string[];
    onChange: (val: string[]) => void;
}> = ({ value, onChange }) => {
    const [customKey, setCustomKey] = useState('');
    const inputRef = useRef<HTMLInputElement>(null);

    const toggle = (key: string) => {
        if (value.includes(key)) {
            onChange(value.filter((k) => k !== key));
        } else {
            onChange([...value, key]);
        }
    };

    const addCustom = () => {
        const trimmed = customKey.trim().replace(/\s+/g, '_').toLowerCase();
        if (trimmed && !value.includes(trimmed)) {
            onChange([...value, trimmed]);
        }
        setCustomKey('');
        inputRef.current?.focus();
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            addCustom();
        }
    };

    const isPreset = (key: string) => PRESET_REQUIRED_INPUTS.some((p) => p.key === key);
    const customTags = value.filter((k) => !isPreset(k));

    return (
        <div className="space-y-3">
            {/* Preset checkboxes */}
            <div className="flex flex-wrap gap-2">
                {PRESET_REQUIRED_INPUTS.map((preset) => {
                    const checked = value.includes(preset.key);
                    return (
                        <button
                            key={preset.key}
                            type="button"
                            onClick={() => toggle(preset.key)}
                            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border transition-colors ${checked
                                    ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                                    : 'bg-white text-slate-600 border-slate-300 hover:border-blue-400 hover:text-blue-600'
                                }`}
                        >
                            {checked ? <XCircle size={12} /> : <Plus size={12} />}
                            {preset.label}
                        </button>
                    );
                })}
            </div>

            {/* Custom tags yang sudah ditambahkan */}
            {customTags.length > 0 && (
                <div className="flex flex-wrap gap-2">
                    {customTags.map((key) => (
                        <span
                            key={key}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-300"
                        >
                            <Tag size={11} />
                            {key}
                            <button
                                type="button"
                                onClick={() => onChange(value.filter((k) => k !== key))}
                                className="ml-0.5 text-amber-600 hover:text-amber-900"
                            >
                                <X size={11} />
                            </button>
                        </span>
                    ))}
                </div>
            )}

            {/* Input custom key */}
            <div className="flex gap-2">
                <input
                    ref={inputRef}
                    type="text"
                    value={customKey}
                    onChange={(e) => setCustomKey(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder="Tambah custom key (contoh: approval_note)"
                    className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all"
                />
                <button
                    type="button"
                    onClick={addCustom}
                    disabled={!customKey.trim()}
                    className="px-3 py-1.5 text-xs bg-slate-800 text-white rounded-lg hover:bg-slate-700 disabled:opacity-40 transition-colors"
                >
                    Add
                </button>
            </div>
        </div>
    );
};

interface Step {
    id?: number;
    name: string;
    step_order: number;
    approver_type: 'ROLE' | 'USER' | 'REQ_DEPT_HEAD' | 'FINANCE_DEPT_HEAD' | 'PURCH_DEPT_HEAD' | 'TARGET_DEPT_ROLE' | 'REQUESTOR';
    role_required?: number | null;
    user_required?: number | null;
    target_department?: number | null;
    required_inputs?: string[];
    is_brand_conditional: boolean;
    master_workflow_criteria?: number | null;
    is_optional: boolean;
    allow_adhoc?: boolean;
    adhoc_user?: number | null;
    adhoc_user_name?: string;
    conditions: any[];
    role_name?: string;
    user_name?: string;
}

interface WorkflowFormProps {
    initialData?: any;
    onClose: () => void;
}

export const WorkflowForm: React.FC<WorkflowFormProps> = ({ initialData, onClose }) => {
    const queryClient = useQueryClient();
    const isEdit = !!initialData;

    const [formData, setFormData] = useState({
        name: initialData?.name || '',
        description: initialData?.description || '',
        module: initialData?.module || '',
        is_active: initialData?.is_active ?? true,
        steps: initialData?.steps || [] as Step[],
    });

    const { data: modules } = useQuery<any>({
        queryKey: ['admin-modules'],
        queryFn: () => api.get('/admin/modules'),
    });

    const { data: MasterWorkflowCondition } = useQuery<any>({
        queryKey: ['admin-master-workflow-conditions'],
        queryFn: () => api.get('/admin/master-workflow-conditions'),
    });

    const { data: roles } = useQuery<any>({
        queryKey: ['admin-roles'],
        queryFn: () => api.get('/admin/roles'),
    });

    const mutation = useMutation({
        mutationFn: (data: any) => {
            if (isEdit) {
                return api.put(`/admin/workflows/${initialData.id}/`, data);
            }
            return api.post('/admin/workflows/', data);
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['admin-workflows'] });
            onClose();
        },
    });

    const handleAddStep = () => {
        const newStep: Step = {
            name: '',
            step_order: formData.steps.length + 1,
            approver_type: 'ROLE',
            role_required: (roles as any)?.results?.[0]?.id || null,
            user_required: null,
            is_brand_conditional: false,
            master_workflow_criteria: null,
            is_optional: false,
            conditions: [],
        };
        setFormData({ ...formData, steps: [...formData.steps, newStep] });
    };

    const handleRemoveStep = (index: number) => {
        const newSteps = formData.steps.filter((_: Step, i: number) => i !== index);
        // Reorder steps
        const reorderedSteps = newSteps.map((step: Step, i: number) => ({ ...step, step_order: i + 1 }));
        setFormData({ ...formData, steps: reorderedSteps });
    };

    const handleStepChange = (index: number, updates: Partial<Step>) => {
        setFormData(prev => {
            const newSteps = [...prev.steps];
            newSteps[index] = { ...newSteps[index], ...updates };
            return { ...prev, steps: newSteps };
        });
    };

    const moveStep = (index: number, direction: 'up' | 'down') => {
        const newSteps = [...formData.steps];
        const targetIndex = direction === 'up' ? index - 1 : index + 1;
        if (targetIndex < 0 || targetIndex >= newSteps.length) return;

        const temp = newSteps[index];
        newSteps[index] = newSteps[targetIndex];
        newSteps[targetIndex] = temp;

        // Update step_order
        const updatedSteps = newSteps.map((step: Step, i: number) => ({ ...step, step_order: i + 1 }));
        setFormData({ ...formData, steps: updatedSteps });
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();

        const cleanedSteps = formData.steps.map((step: Step) => ({
            ...step,
            conditions: step.is_optional ? (step.conditions || []) : []
        }));

        let hasEmptyCondition = false;
        cleanedSteps.forEach((step: Step) => {
            if (step.is_optional && step.conditions) {
                step.conditions.forEach((condition: any) => {
                    if (condition.value === undefined || condition.value === null || condition.value.toString().trim() === '' || isNaN(condition.value)) {
                        hasEmptyCondition = true;
                    }
                });
            }
        });

        if (hasEmptyCondition) {
            alert('Please input a value for optional step criteria');
            return;
        }

        mutation.mutate({
            ...formData,
            module: parseInt(formData.module as string),
            total_steps: formData.steps.length,
            steps: cleanedSteps,
        });
    };

    const { data: departments } = useQuery<any>({
        queryKey: ['admin-departments'],
        queryFn: () => api.get('/admin/departments'),
    });

    const moduleOptions = ((modules as any)?.results || []).map((m: any) => ({ value: m.id, label: m.name }));
    const roleOptions = ((roles as any)?.results || []).map((r: any) => ({ value: r.id, label: r.name }));
    const departmentList = Array.isArray(departments) ? departments : ((departments as any)?.results || []);
    const departmentOptions = departmentList.map((d: any) => ({ value: d.id, label: d.name }));

    return (
        <form onSubmit={handleSubmit} className="space-y-6 animate-in zoom-in-95 duration-300">
            <div className="flex items-center justify-between">
                <div>
                    <h2 className="text-2xl font-bold text-slate-900">{isEdit ? 'Edit Workflow' : 'Create New Workflow'}</h2>
                    <p className="text-slate-500 text-sm">Define the approval sequence and rules.</p>
                </div>
                <div className="flex gap-2">
                    <Button type="button" variant="outline" onClick={onClose} className="gap-2">
                        <X size={16} /> Cancel
                    </Button>
                    <Button type="submit" disabled={mutation.isPending} className="gap-2 bg-blue-600 hover:bg-blue-700">
                        <Save size={16} /> {mutation.isPending ? 'Saving...' : 'Save Workflow'}
                    </Button>
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                <Card className="p-6 space-y-4 lg:col-span-1 border-slate-100 shadow-sm">
                    <h3 className="text-sm font-black text-slate-400 uppercase tracking-widest border-b border-slate-50 pb-2">Basic Information</h3>
                    <Input
                        label="Workflow Name"
                        placeholder="e.g. Purchase Order Approval"
                        value={formData.name}
                        onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                        required
                    />
                    <Textarea
                        label="Description"
                        placeholder="Describe what this workflow is for..."
                        value={formData.description}
                        onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                        className="h-32"
                    />
                    <Select
                        label="Target Module"
                        options={[{ value: '', label: 'Select Module' }, ...moduleOptions]}
                        value={formData.module}
                        onChange={(e) => setFormData({ ...formData, module: e.target.value })}
                        required
                    />
                    <div className="flex items-center gap-2 pt-2">
                        <input
                            type="checkbox"
                            id="is_active"
                            checked={formData.is_active}
                            onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })}
                            className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                        <label htmlFor="is_active" className="text-sm font-bold text-slate-700 select-none">
                            Active Definition
                        </label>
                    </div>
                </Card>

                <div className="lg:col-span-2 space-y-4">
                    <div className="flex items-center justify-between">
                        <h3 className="text-sm font-black text-slate-400 uppercase tracking-widest">Workflow Steps</h3>
                        <Button type="button" size="sm" onClick={handleAddStep} className="gap-2 bg-slate-900">
                            <Plus size={14} /> Add Step
                        </Button>
                    </div>

                    <div className="space-y-3">
                        {formData.steps.map((step: Step, index: number) => (
                            <div key={index} className="flex gap-4 items-start animate-in slide-in-from-left-4 duration-300" style={{ animationDelay: `${index * 50}ms` }}>
                                <div className="flex flex-col gap-1 pt-8">
                                    <button
                                        type="button"
                                        onClick={() => moveStep(index, 'up')}
                                        disabled={index === 0}
                                        className="p-1 hover:bg-slate-100 rounded disabled:opacity-30 text-slate-400"
                                    >
                                        <ArrowUp size={16} />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => moveStep(index, 'down')}
                                        disabled={index === formData.steps.length - 1}
                                        className="p-1 hover:bg-slate-100 rounded disabled:opacity-30 text-slate-400"
                                    >
                                        <ArrowDown size={16} />
                                    </button>
                                </div>

                                <Card className="flex-1 p-4 border-slate-100 shadow-sm relative group">
                                    <div className="absolute -left-3 top-4 w-6 h-6 rounded-full bg-slate-900 text-white text-[10px] font-black flex items-center justify-center border-2 border-white shadow-sm">
                                        {index + 1}
                                    </div>
                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                        <div className="md:col-span-1">
                                            <Input
                                                label="Step Name"
                                                placeholder="e.g. Dept Head Review"
                                                value={step.name}
                                                onChange={(e) => handleStepChange(index, { name: e.target.value })}
                                                required
                                            />
                                        </div>
                                        <div className="md:col-span-1">
                                            <Select
                                                label="Approver Type"
                                                options={[
                                                    { value: 'REQ_DEPT_HEAD', label: 'Department Approval' },
                                                    { value: 'PURCH_DEPT_HEAD', label: 'Purchasing Approval' },
                                                    { value: 'TARGET_DEPT_ROLE', label: 'Target Dept Role' },
                                                    { value: 'ROLE', label: 'Role-based (Global)' },
                                                    { value: 'USER', label: 'Specific User' },
                                                    { value: 'REQUESTOR', label: 'Requestor (Assign Back)' }
                                                ]}
                                                value={step.approver_type}
                                                onChange={(e) => {
                                                    const type = e.target.value as any;
                                                    const updates: Partial<Step> = { approver_type: type };
                                                    if (type === 'ROLE') {
                                                        updates.role_required = (roles as any)?.results?.[0]?.id || null;
                                                        updates.user_required = null;
                                                        updates.target_department = null;
                                                    } else if (type === 'USER') {
                                                        updates.user_required = null;
                                                        updates.user_name = '';
                                                        updates.role_required = null;
                                                        updates.target_department = null;
                                                    } else if (type === 'REQUESTOR') {
                                                        updates.role_required = null;
                                                        updates.user_required = null;
                                                        updates.target_department = null;
                                                    } else if (type === 'FINANCE_DEPT_HEAD') {
                                                        updates.required_inputs = ['po_number', 'quotation'];
                                                    }
                                                    handleStepChange(index, updates);
                                                }}
                                                required
                                            />
                                        </div>
                                        <div className="md:col-span-1 flex gap-4 items-end">
                                            {step.approver_type === 'ROLE' ? (
                                                <Select
                                                    label="Role Required"
                                                    options={roleOptions}
                                                    value={step.role_required || ''}
                                                    onChange={(e) => handleStepChange(index, { role_required: parseInt(e.target.value) })}
                                                    required
                                                />
                                            ) : step.approver_type === 'USER' ? (
                                                <UserSearchSelect
                                                    label="User Required"
                                                    value={step.user_required}
                                                    selectedName={step.user_name}
                                                    onChange={(userId, userName) =>
                                                        handleStepChange(index, {
                                                            user_required: userId,
                                                            user_name: userName,
                                                        })
                                                    }
                                                    placeholder="Cari nama / username..."
                                                    required
                                                />
                                            ) : step.approver_type === 'TARGET_DEPT_ROLE' ? (
                                                <div className="w-full space-y-2">
                                                    <Select
                                                        label="Target Department"
                                                        options={departmentOptions}
                                                        value={step.target_department || ''}
                                                        onChange={(e) => handleStepChange(index, { target_department: parseInt(e.target.value) })}
                                                        required
                                                    />
                                                </div>
                                            ) : step.approver_type === 'REQUESTOR' ? (
                                                <div className="w-full text-xs text-slate-500 italic pb-2 flex items-center h-10">
                                                    Assigned back to requestor
                                                </div>
                                            ) :
                                                ''
                                            }
                                            <button
                                                type="button"
                                                onClick={() => handleRemoveStep(index)}
                                                className="p-2.5 text-slate-300 hover:text-red-500 hover:bg-red-50 rounded-lg mb-0.5 transition-colors"
                                            >
                                                <Trash2 size={18} />
                                            </button>
                                        </div>
                                    </div>

                                    <div className="flex flex-col md:flex-row gap-6 mt-4 pt-3 border-t border-slate-50">
                                        <div className="flex items-center gap-2">
                                            <input
                                                type="checkbox"
                                                id={`brand-cond-${index}`}
                                                checked={step.is_brand_conditional}
                                                onChange={(e) => handleStepChange(index, { is_brand_conditional: e.target.checked })}
                                                className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                                            />
                                            <label htmlFor={`brand-cond-${index}`} className="text-xs font-bold text-slate-700 select-none">
                                                Use Conditions?
                                            </label>
                                        </div>
                                        {step.is_brand_conditional && (
                                            <div className='w-[30%]'>
                                                <Select
                                                    value={step.master_workflow_criteria?.toString() || ''}
                                                    onChange={(e) => handleStepChange(index, { master_workflow_criteria: e.target.value ? parseInt(e.target.value) : null })}
                                                    options={((MasterWorkflowCondition as any)?.results || []).map((c: any) => ({ value: c.id, label: c.name }))}
                                                    required
                                                />
                                            </div>
                                        )}
                                    </div>

                                    <div className="flex flex-col gap-4 mt-4 pt-3 border-t border-slate-50">
                                        {/* Required Inputs */}
                                        <div className="space-y-2">
                                            <label className="flex items-center gap-1.5 text-xs font-black text-slate-500 uppercase tracking-widest">
                                                <Tag size={12} />
                                                Required Inputs
                                                <span className="font-normal normal-case tracking-normal text-slate-400">(field yang wajib diisi approver saat menyetujui)</span>
                                            </label>
                                            <RequiredInputsEditor
                                                value={step.required_inputs || []}
                                                onChange={(val) => handleStepChange(index, { required_inputs: val })}
                                            />
                                            {step.approver_type === 'REQ_DEPT_HEAD' && step.required_inputs?.includes('approval_quotation') && (
                                                <p className="text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg p-2 font-medium">
                                                    💡 <strong>Info:</strong> Input <code>approval_quotation</code> pada Department Approval hanya akan ditagihkan kepada <strong>Approval Pertama</strong> dari struktur organisasi. Level di atasnya (Dept Head, GM, dll.) otomatis tidak perlu memilih ulang.
                                                </p>
                                            )}
                                        </div>

                                        {/* Optional Step & Ad-Hoc Approval */}
                                        <div className="flex flex-wrap items-center gap-6 pt-3 border-t border-slate-50">
                                            <div className="flex items-center gap-2">
                                                <input
                                                    type="checkbox"
                                                    id={`optional-${index}`}
                                                    checked={step.is_optional}
                                                    onChange={(e) => handleStepChange(index, { is_optional: e.target.checked })}
                                                    className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                                                />
                                                <label htmlFor={`optional-${index}`} className="text-xs font-bold text-slate-700 select-none">
                                                    Optional Step
                                                </label>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <input
                                                    type="checkbox"
                                                    id={`allow-adhoc-${index}`}
                                                    checked={Boolean(step.allow_adhoc)}
                                                    onChange={(e) =>
                                                        handleStepChange(index, {
                                                            allow_adhoc: e.target.checked,
                                                            adhoc_user: e.target.checked ? (step.adhoc_user || null) : null,
                                                            adhoc_user_name: e.target.checked ? (step.adhoc_user_name || '') : '',
                                                        })
                                                    }
                                                    className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                                />
                                                <label htmlFor={`allow-adhoc-${index}`} className="text-xs font-bold text-slate-700 select-none">
                                                    Allow Optional Ad-Hoc Approval
                                                </label>
                                            </div>
                                            {step.allow_adhoc && (
                                                <div className="w-full md:w-72">
                                                    <UserSearchSelect
                                                        label="Ad-Hoc User (Ditentukan Admin)"
                                                        value={step.adhoc_user}
                                                        selectedName={step.adhoc_user_name}
                                                        onChange={(userId, userName) =>
                                                            handleStepChange(index, {
                                                                adhoc_user: userId,
                                                                adhoc_user_name: userName,
                                                            })
                                                        }
                                                        placeholder="Cari nama / username ad-hoc..."
                                                        required
                                                    />
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    {step.is_optional && (
                                        <div className="mt-4 pt-3 border-t border-slate-50">
                                            <CriteriaRuleBuilder
                                                moduleId={formData.module}
                                                conditions={step.conditions || []}
                                                onChange={(conditions) => handleStepChange(index, { conditions })}
                                            />
                                        </div>
                                    )}
                                </Card>
                            </div>
                        ))}

                        {formData.steps.length === 0 && (
                            <div className="border-2 border-dashed border-slate-100 rounded-2xl p-12 text-center bg-slate-50/50">
                                <Plus className="mx-auto text-slate-300 mb-2" size={32} />
                                <p className="text-sm font-bold text-slate-400">No steps defined yet</p>
                                <p className="text-xs text-slate-500 mt-1">Add at least one step to complete the workflow sequence.</p>
                                <Button type="button" variant="outline" size="sm" onClick={handleAddStep} className="mt-4 gap-2 bg-white">
                                    <Plus size={14} /> Add First Step
                                </Button>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </form>
    );
};
