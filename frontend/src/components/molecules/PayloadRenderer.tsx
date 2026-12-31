import { useState, useEffect } from 'react';
import { ShoppingCart, Wallet, Users, FileText, Info, ShieldAlert, Flame, BellOff, ClipboardCheck } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/atoms/Card';
import { Badge } from '@/components/atoms/Badge';
import { formatCurrency } from '@/lib/utils';
import { prNonTradeService } from '@/services/prNonTradeService';

interface PayloadRendererProps {
    moduleCode: string;
    payload: any;
}

const DescriptionBadge = ({ desc }: { desc: string }) => {
    if (!desc) return null;
    return (
        <div className="mt-1 flex items-center gap-1.5 text-sm py-1 rounded-lg text-slate-700 max-w-full">
            <span className="font-semibold text-slate-800 truncate" title={desc}>{desc}</span>
        </div>
    );
};

export const PayloadRenderer = ({ moduleCode, payload }: PayloadRendererProps) => {
    const [carTbrDesc, setCarTbrDesc] = useState('');
    const [assetDesc, setAssetDesc] = useState('');
    const [wbsDesc, setWbsDesc] = useState('');
    const [equipmentDesc, setEquipmentDesc] = useState('');

    useEffect(() => {
        setCarTbrDesc('');
        setAssetDesc('');
        setWbsDesc('');
        setEquipmentDesc('');

        if (moduleCode !== 'PR_NON_TRADE' || !payload) return;

        if (payload.car_tbr_no) {
            prNonTradeService.searchCarNumbers(payload.car_tbr_no).then(res => {
                const list = Array.isArray(res) ? res : res.results || [];
                const match = list.find(i => String(i.code).trim() === String(payload.car_tbr_no).trim()) || list[0];
                if (match) setCarTbrDesc(match.description || match.name || '');
            }).catch(() => { });
        }
        if (payload.asset_no) {
            prNonTradeService.searchAssets(payload.asset_no).then(res => {
                const list = Array.isArray(res) ? res : res.results || [];
                const match = list.find(i => String(i.code).trim() === String(payload.asset_no).trim()) || list[0];
                if (match) setAssetDesc(match.description || match.name || match.category || '');
            }).catch(() => { });
        }
        if (payload.wbs_no) {
            prNonTradeService.searchWBS(payload.wbs_no).then(res => {
                const list = Array.isArray(res) ? res : res.results || [];
                const match = list.find(i => String(i.code).trim() === String(payload.wbs_no).trim()) || list[0];
                if (match) setWbsDesc(match.description || match.name || '');
            }).catch(() => { });
        }
        if (payload.equipment_name) {
            prNonTradeService.searchEquipments(payload.equipment_name).then(res => {
                const list = Array.isArray(res) ? res : res.results || [];
                const match = list.find(i => String(i.code).trim() === String(payload.equipment_name).trim() || (i.name && i.name.trim() === String(payload.equipment_name).trim())) || list[0];
                if (match) setEquipmentDesc(match.description || (match.plant ? `Plant: ${match.plant}` : '') || '');
            }).catch(() => { });
        }
    }, [moduleCode, payload?.car_tbr_no, payload?.asset_no, payload?.wbs_no, payload?.equipment_name]);
    const renderEOrder = () => (
        <div className="space-y-6 overflow-x-auto">
            <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                    <p className="text-sm font-semibold text-slate-500 uppercase">Distributor</p>
                    <p className="font-medium text-slate-900">{payload.distributor || '-'}</p>
                </div>
                <div className="space-y-1">
                    <p className="text-sm font-semibold text-slate-500 uppercase">Order Type</p>
                    <Badge variant="info">
                        {payload.order_type === '1' ? 'Fix Order' :
                            payload.order_type === '2' ? 'Additional Order' :
                                payload.order_type === '3' ? 'Urgent Order' : 'Unknown'}
                    </Badge>
                </div>
            </div>

            <div className="rounded-xl border border-slate-100">
                <table className="w-full text-sm">
                    <thead className="bg-slate-50 border-b border-slate-100">
                        <tr>
                            <th className="px-4 py-2 text-left font-semibold text-slate-600">Product</th>
                            <th className="px-4 py-2 text-right font-semibold text-slate-600">Qty</th>
                            <th className="px-4 py-2 text-right font-semibold text-slate-600">Price</th>
                            <th className="px-4 py-2 text-right font-semibold text-slate-600">Total</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                        {(payload.items || []).map((item: any, i: number) => (
                            <tr key={i} className="hover:bg-slate-50/50">
                                <td className="px-4 py-3 font-medium text-slate-800">{item.name}</td>
                                <td className="px-4 py-3 text-right text-slate-600">{item.qty} {item.uom}</td>
                                <td className="px-4 py-3 text-right text-slate-600">{formatCurrency(item.price)}</td>
                                <td className="px-4 py-3 text-right font-semibold text-slate-900">
                                    {formatCurrency(item.qty * item.price)}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                    <tfoot className="bg-slate-50/50 font-bold">
                        <tr>
                            <td colSpan={3} className="px-4 py-3 text-right text-slate-700">Grand Total</td>
                            <td className="px-4 py-3 text-right text-blue-700 text-lg">
                                {formatCurrency(payload.total_amount)}
                            </td>
                        </tr>
                    </tfoot>
                </table>
            </div>
        </div>
    );

    const renderFinance = () => (
        <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                    <p className="text-sm font-semibold text-slate-500 uppercase">Claim Category</p>
                    <p className="font-medium text-slate-900">{payload.category || '-'}</p>
                </div>
                <div className="space-y-1">
                    <p className="text-sm font-semibold text-slate-500 uppercase">Expense Date</p>
                    <p className="font-medium text-slate-900">{payload.expense_date || '-'}</p>
                </div>
            </div>

            <div className="bg-emerald-50/30 rounded-xl p-4 border border-emerald-100">
                <p className="text-sm font-bold text-emerald-700 uppercase mb-2">Total Claim Amount</p>
                <p className="text-2xl font-black text-emerald-800 tracking-tight">
                    {formatCurrency(payload.amount)}
                </p>
            </div>

            <div className="space-y-2">
                <p className="text-sm font-semibold text-slate-500 uppercase">Description</p>
                <p className="text-sm text-slate-700 leading-relaxed bg-white p-4 rounded-xl border border-slate-100 shadow-sm">
                    {payload.description}
                </p>
            </div>
        </div>
    );

    const renderHR = () => (
        <div className="space-y-6">
            <div className="grid grid-cols-2 gap-6">
                <div className="space-y-2">
                    <p className="text-sm font-semibold text-slate-500 uppercase">Leave Type</p>
                    <Badge variant="secondary" className="px-3 py-1 font-bold text-sm">
                        {payload.leave_type.toUpperCase()}
                    </Badge>
                </div>
                <div className="space-y-2">
                    <p className="text-sm font-semibold text-slate-500 uppercase">Duration</p>
                    <p className="text-lg font-bold text-slate-900">{payload.days} Business Days</p>
                </div>
            </div>

            <div className="flex items-center justify-between p-4 rounded-xl bg-blue-50/50 border border-blue-100">
                <div className="space-y-1">
                    <p className="text-[10px] font-bold text-blue-700 uppercase">Start Date</p>
                    <p className="font-bold text-slate-900">{payload.start_date}</p>
                </div>
                <div className="h-8 w-px bg-blue-200"></div>
                <div className="space-y-1 text-right">
                    <p className="text-[10px] font-bold text-blue-700 uppercase">End Date</p>
                    <p className="font-bold text-slate-900">{payload.end_date}</p>
                </div>
            </div>

            <div className="space-y-2">
                <p className="text-sm font-semibold text-slate-500 uppercase">Reason for Leave</p>
                <div className="flex gap-3 items-start bg-white p-4 rounded-xl border border-slate-100 shadow-sm">
                    <Info size={18} className="text-blue-500 shrink-0 mt-0.5" />
                    <p className="text-sm text-slate-700 italic leading-relaxed">
                        "{payload.reason}"
                    </p>
                </div>
            </div>
        </div>
    );

    const renderPRNonTrade = () => (
        <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                    <p className="text-sm font-semibold text-slate-500 uppercase">Purpose</p>
                    <p className="text-lg font-bold text-slate-900">{payload.purpose}</p>
                </div>
                <div className="space-y-1">
                    <p className="text-sm font-semibold text-slate-500 uppercase">Requestor</p>
                    <p className="font-medium text-slate-900">{payload.requestor_name + " - " + payload.requester_department + " - " + payload.requester_company || '-'}</p>
                </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                    <p className="text-sm font-semibold text-slate-500 uppercase">Equipment Name</p>
                    <p className="text-lg font-bold text-slate-900">{payload.equipment_name || '-'}</p>
                    <DescriptionBadge desc={equipmentDesc} />
                </div>
                <div className="space-y-1">
                    <p className="text-sm font-semibold text-slate-500 uppercase">CAR/TBR No.</p>
                    <p className="font-medium text-slate-900">{payload.car_tbr_no || '-'}</p>
                    <DescriptionBadge desc={carTbrDesc} />
                </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
                {payload.asset_type == 'non_wbs' && (
                    <div className="space-y-1">
                        <p className="text-sm font-semibold text-slate-500 uppercase">Asset Number</p>
                        <p className="text-lg font-bold text-slate-900">{payload.asset_no || '-'}</p>
                        <DescriptionBadge desc={assetDesc} />
                    </div>
                )}
                {payload.asset_type == 'wbs' && (
                    <div className="space-y-1">
                        <p className="text-sm font-semibold text-slate-500 uppercase">WBS Number</p>
                        <p className="text-lg font-bold text-slate-900">{payload.wbs_no || '-'}</p>
                        <DescriptionBadge desc={wbsDesc} />
                    </div>
                )}
                <div className="space-y-1">
                    <p className="text-sm font-semibold text-slate-500 uppercase">Asset Type</p>
                    <p className="font-medium text-slate-900">{payload.asset_type == 'wbs' ? 'WBS' : payload.asset_type == 'non_wbs' ? 'Non WBS' : '-'}</p>
                </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                    <p className="text-sm font-semibold text-slate-500 uppercase">Purchase Type</p>
                    <p className="text-lg font-bold text-slate-900">{payload.purchase_type == 'asset' ? 'Assets' : 'Non Assets'}</p>
                </div>
                <div className="space-y-1">
                    <p className="text-sm font-semibold text-slate-500 uppercase">Goods/Service Type</p>
                    <p className="font-medium text-slate-900">{payload.goods_service_type == 'not_lumpsum' ? 'Non Lumpsum' : 'Lumpsum'}</p>
                </div>
            </div>
            <div className="rounded-xl border border-slate-100">
                <table className="w-full text-sm">
                    <thead className="bg-slate-50 border-b border-slate-100">
                        <tr>
                            <th className="px-4 py-2 text-left font-semibold text-slate-600">Item</th>
                            <th className="px-4 py-2 text-right font-semibold text-slate-600">Qty</th>
                            <th className="px-4 py-2 text-right font-semibold text-slate-600">Remark</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                        {(payload.items || []).map((item: any, i: number) => (
                            <tr key={i} className="hover:bg-slate-50/50">
                                <td className="px-4 py-3 font-medium text-slate-800">{item.description}</td>
                                <td className="px-4 py-3 text-right text-slate-600">{item.quantity} {item.unit}</td>
                                <td className="px-4 py-3 text-right text-slate-600">{item.remark}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                    <p className="text-sm font-semibold text-slate-500 uppercase">Remark</p>
                    <p className="text-lg font-bold text-slate-900">{payload.submission_remark}</p>
                </div>
            </div>
        </div>
    );

    const isPikModule = String(moduleCode || '').toUpperCase().includes('PIK');

    const formatFieldLabel = (key: string) =>
        key
            .replace(/_/g, ' ')
            .replace(/([a-z])([A-Z])/g, '$1 $2')
            .replace(/\b\w/g, (c) => c.toUpperCase());

    const renderDynamicEntries = (obj: Record<string, any>, skipKeys: Set<string> = new Set()) => {
        if (!obj || typeof obj !== 'object') return null;
        const entries = Object.entries(obj).filter(
            ([k, v]) => !skipKeys.has(k) && v !== null && v !== undefined && v !== '' && typeof v !== 'object'
        );
        if (entries.length === 0) return null;
        return (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {entries.map(([key, value]) => (
                    <div key={key} className="space-y-1">
                        <p className="text-sm font-semibold text-slate-500 uppercase tracking-wider">
                            {formatFieldLabel(key)}
                        </p>
                        <p className="text-sm font-medium text-slate-900 break-words">
                            {typeof value === 'boolean' ? (
                                <Badge variant={value ? 'success' : 'secondary'}>{value ? 'Ya' : 'Tidak'}</Badge>
                            ) : (
                                String(value)
                            )}
                        </p>
                    </div>
                ))}
            </div>
        );
    };

    const renderPik = () => {
        const safePayload = payload || {};
        const jseaData = safePayload.jsea || safePayload.jsa;
        const hwpData = safePayload.hwp;
        const pipaData = safePayload.pipa;

        const employeeRows = Array.isArray(safePayload.employee_checklist) ? safePayload.employee_checklist : [];
        const toolsRows = Array.isArray(safePayload.entry_tools_item) ? safePayload.entry_tools_item : [];

        const reservedKeys = new Set([
            'jsa',
            'jsea',
            'hwp',
            'pipa',
            'employee_checklist',
            'entry_tools_item',
            'is_hot_work',
            'is_alarm_deactivation',
            'is_roof_area',
            'reference_id',
            'transaction_id',
        ]);

        const jseaRows = Array.isArray(jseaData?.items)
            ? jseaData.items
            : Array.isArray(jseaData?.steps)
                ? jseaData.steps
                : Array.isArray(jseaData)
                    ? jseaData
                    : null;

        return (
            <div className="space-y-6">
                {/* 1. Informasi Awal Form PIK */}
                <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                        <div className="flex items-center gap-2 text-sm font-bold text-slate-800">
                            <ClipboardCheck size={16} className="text-indigo-600" />
                            <span>Informasi Form PIK</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                            {safePayload.is_roof_area !== undefined && (
                                <Badge variant={safePayload.is_roof_area ? 'warning' : 'secondary'}>
                                    Area Atas / Roof: {safePayload.is_roof_area ? 'Yes' : 'No'}
                                </Badge>
                            )}
                            {safePayload.is_hot_work !== undefined && (
                                <Badge variant={safePayload.is_hot_work ? 'warning' : 'secondary'}>
                                    Hot Work: {safePayload.is_hot_work ? 'Ya' : 'Tidak'}
                                </Badge>
                            )}
                            {safePayload.is_alarm_deactivation !== undefined && (
                                <Badge variant={safePayload.is_alarm_deactivation ? 'error' : 'secondary'}>
                                    Penonaktifan Alarm: {safePayload.is_alarm_deactivation ? 'Ya' : 'Tidak'}
                                </Badge>
                            )}
                        </div>
                    </div>
                    {renderDynamicEntries(safePayload, reservedKeys) || (
                        <p className="text-sm text-slate-400">Tidak ada detail tambahan pada Form PIK.</p>
                    )}
                </div>

                {/* Employee Checklist */}
                {employeeRows.length > 0 && (
                    <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                        <p className="text-sm font-bold text-slate-800">Employee Checklist</p>
                        <div className="rounded-lg border border-slate-100 overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead className="bg-slate-50 border-b border-slate-100 text-slate-600 uppercase">
                                    <tr>
                                        <th className="px-3 py-2 text-left">No</th>
                                        <th className="px-3 py-2 text-left">Nama Pekerja</th>
                                        <th className="px-3 py-2 text-left">NRP</th>
                                        <th className="px-3 py-2 text-left">MCU</th>
                                        <th className="px-3 py-2 text-left">Training</th>
                                        <th className="px-3 py-2 text-left">No. Loker</th>
                                        <th className="px-3 py-2 text-left">Loker Valid</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {employeeRows.map((emp: any, i: number) => (
                                        <tr key={i}>
                                            <td className="px-3 py-2">{emp.row_number || i + 1}</td>
                                            <td className="px-3 py-2 font-medium text-slate-900">{emp.nama_pekerja || '-'}</td>
                                            <td className="px-3 py-2">{emp.nrp || '-'}</td>
                                            <td className="px-3 py-2">{emp.hasil_mcu || '-'}</td>
                                            <td className="px-3 py-2">{emp.hasil_training || '-'}</td>
                                            <td className="px-3 py-2">{emp.no_loker || '-'}</td>
                                            <td className="px-3 py-2 whitespace-nowrap">{emp.loker_start_date || '-'} s/d {emp.loker_end_date || '-'}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {/* Entry Tools Item */}
                {toolsRows.length > 0 && (
                    <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                        <p className="text-sm font-bold text-slate-800">Entry Tools Item</p>
                        <div className="rounded-lg border border-slate-100 overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead className="bg-slate-50 border-b border-slate-100 text-slate-600 uppercase">
                                    <tr>
                                        <th className="px-3 py-2 text-left">No</th>
                                        <th className="px-3 py-2 text-left">Nama Peralatan / Mesin / Bahan Kimia</th>
                                        <th className="px-3 py-2 text-left">Kondisi</th>
                                        <th className="px-3 py-2 text-right">Jumlah</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {toolsRows.map((t: any, i: number) => (
                                        <tr key={i}>
                                            <td className="px-3 py-2">{t.row_number || i + 1}</td>
                                            <td className="px-3 py-2 font-medium text-slate-900">{t.nama_alat || '-'}</td>
                                            <td className="px-3 py-2">{t.kondisi || '-'}</td>
                                            <td className="px-3 py-2 text-right font-semibold">{t.jumlah ?? '-'}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {/* 2. Form JSEA / JSA */}
                {jseaData && (
                    <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3">
                        <div className="flex items-center justify-between border-b border-indigo-100 pb-2">
                            <div className="flex items-center gap-2 text-sm font-bold text-indigo-950">
                                <ShieldAlert size={16} className="text-indigo-600" />
                                <span>Form JSEA / JSA (Job Safety & Environmental Analysis)</span>
                            </div>
                            <Badge variant="info">JSEA</Badge>
                        </div>

                        {!Array.isArray(jseaData) && renderDynamicEntries(jseaData, new Set(['items', 'steps']))}

                        {jseaRows && jseaRows.length > 0 && (
                            <div className="rounded-lg border border-indigo-100 bg-white overflow-x-auto">
                                <table className="w-full text-sm">
                                    <thead className="bg-indigo-50/70 border-b border-indigo-100 text-indigo-900">
                                        <tr>
                                            {Object.keys(jseaRows[0]).map((col) => (
                                                <th key={col} className="px-3 py-2 text-left font-semibold uppercase">
                                                    {formatFieldLabel(col)}
                                                </th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {jseaRows.map((row: any, idx: number) => (
                                            <tr key={idx} className="hover:bg-slate-50/60">
                                                {Object.keys(jseaRows[0]).map((col) => (
                                                    <td key={col} className="px-3 py-2 text-slate-700">
                                                        {row[col] != null ? String(row[col]) : '-'}
                                                    </td>
                                                ))}
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                )}

                {/* 3. Form HWP (Hot Work Permit) */}
                {hwpData && (
                    <div className="rounded-xl border border-orange-200 bg-orange-50/40 p-4 space-y-3">
                        <div className="flex items-center justify-between border-b border-orange-100 pb-2">
                            <div className="flex items-center gap-2 text-sm font-bold text-orange-950">
                                <Flame size={16} className="text-orange-600" />
                                <span>Form HWP (Hot Work Permit)</span>
                            </div>
                            <Badge variant="warning">Hot Work</Badge>
                        </div>
                        {renderDynamicEntries(hwpData)}
                    </div>
                )}

                {/* 4. Form PIPA */}
                {pipaData && (
                    <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-4 space-y-3">
                        <div className="flex items-center justify-between border-b border-rose-100 pb-2">
                            <div className="flex items-center gap-2 text-sm font-bold text-rose-950">
                                <BellOff size={16} className="text-rose-600" />
                                <span>Form PIPA (Penonaktifan Alarm / Proteksi)</span>
                            </div>
                            <Badge variant="error">PIPA</Badge>
                        </div>
                        {renderDynamicEntries(pipaData)}
                    </div>
                )}
            </div>
        );
    };

    const renderGeneric = () => (
        <pre className="p-4 bg-slate-900 text-slate-50 rounded-xl overflow-auto text-sm font-mono max-h-[400px]">
            {JSON.stringify(payload, null, 2)}
        </pre>
    );

    const getModuleConfig = () => {
        if (isPikModule) {
            return { title: 'Form PIK Details (JSEA & PIPA)', icon: ShieldAlert, color: 'text-indigo-600', bg: 'bg-indigo-50' };
        }
        switch (moduleCode) {
            case 'EORDER': return { title: 'Purchase Order Details', icon: ShoppingCart, color: 'text-blue-600', bg: 'bg-blue-50' };
            case 'FINANCE': return { title: 'Expense Claim Details', icon: Wallet, color: 'text-emerald-600', bg: 'bg-emerald-50' };
            case 'HR': return { title: 'Leave Request Details', icon: Users, color: 'text-purple-600', bg: 'bg-purple-50' };
            case 'PR_NON_TRADE': return { title: 'PR Non-Trade Details', icon: Wallet, color: 'text-emerald-600', bg: 'bg-emerald-50' };
            default: return { title: 'Request Payload', icon: FileText, color: 'text-slate-600', bg: 'bg-slate-50' };
        }
    };

    const config = getModuleConfig();

    return (
        <Card className="border-slate-100 shadow-sm bg-slate-50/30">
            <CardHeader className="flex flex-row items-center gap-4 border-b border-slate-100 bg-white rounded-t-xl">
                <div className={`p-2 rounded-lg ${config.bg}`}>
                    <config.icon className={config.color} size={20} />
                </div>
                <div>
                    <CardTitle className="text-lg">{config.title}</CardTitle>
                    <p className="text-sm text-slate-500 font-medium mt-0.5">Reference: {payload.reference_id || payload.transaction_id || payload.filename || 'N/A'}</p>
                </div>
            </CardHeader>
            <CardContent className="pt-6 w-full overflow-x-auto">
                {isPikModule ? renderPik() :
                    moduleCode === 'EORDER' ? renderEOrder() :
                        moduleCode === 'FINANCE' ? renderFinance() :
                            moduleCode === 'HR' ? renderHR() :
                                moduleCode === 'PR_NON_TRADE' ? renderPRNonTrade() :
                                    renderGeneric()}
            </CardContent>
        </Card>
    );
};
