import { useState } from 'react';
import { ShieldAlert, Flame, BellOff, CheckCircle2, Loader2, Trash2, Plus } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/atoms/Card';
import { Button } from '@/components/atoms/Button';
import { useToast } from '@/context/ToastContext';

export interface JseaRow {
    process: string;
    aktivitas: string;
    bahaya: string;
    resiko: string;
    alat_pelindung_diri: string;
    metode_pengendalian: string;
    note: string;
}

const EMPTY_JSEA_ROW: JseaRow = {
    process: '',
    aktivitas: '',
    bahaya: '',
    resiko: '',
    alat_pelindung_diri: '',
    metode_pengendalian: '',
    note: '',
};

const JSEA_OPTIONS = {
    process: [
        'Produksi',
        'Maintenance / Perbaikan',
        'Instalasi / Konstruksi',
        'Warehouse / Logistik',
        'Utility / Elektrikal',
        'Cleaning / Sanitasi',
    ],
    aktivitas: [
        'Pekerjaan Ketinggian',
        'Pengelasan / Pemotongan',
        'Pekerjaan Listrik',
        'Pengangkatan / Lifting',
        'Pengecatan / Bahan Kimia',
        'Pembongkaran / Sipil',
    ],
    bahaya: [
        'Terjatuh dari Ketinggian',
        'Percikan Api / Kebakaran',
        'Sengatan Listrik',
        'Tertimpa Material',
        'Paparan Bahan Kimia / Debu',
        'Kebisingan / Suhu Panas',
    ],
    resiko: [
        'Cedera Berat / Patah Tulang',
        'Luka Bakar / Kebakaran',
        'Luka Ringan / Memar',
        'Gangguan Pernapasan',
        'Kerusakan Peralatan',
    ],
    alat_pelindung_diri: [
        'Helm, Sepatu Safety, Sarung Tangan',
        'Full Body Harness, Helm, Sepatu Safety',
        'Kedok Las, Apron, Sarung Tangan Kulit',
        'Masker / Respirator, Kacamata Safety',
        'Earplug / Earmuff, Sepatu Safety',
    ],
    metode_pengendalian: [
        'Izin Kerja (PTW) & Pengawasan',
        'Lockout / Tagout (LOTO)',
        'Barikade Area & Rambu Peringatan',
        'Penyediaan APAR & Fire Watcher',
        'Isolasi Sumber Energi / Ventilasi',
    ],
};

function parseInitialJseaRows(initialPayload?: Record<string, any>): JseaRow[] {
    const raw = initialPayload?.jsea || initialPayload?.jsa;
    const list = Array.isArray(raw)
        ? raw
        : Array.isArray(raw?.items)
            ? raw.items
            : Array.isArray(raw?.steps)
                ? raw.steps
                : null;

    if (list && list.length > 0) {
        return list.map((item: any) => ({
            process: item.process || '',
            aktivitas: item.aktivitas || item.activity_name || '',
            bahaya: item.bahaya || item.hazards || '',
            resiko: item.resiko || '',
            alat_pelindung_diri: item.alat_pelindung_diri || item.ppe_and_controls || '',
            metode_pengendalian: item.metode_pengendalian || '',
            note: item.note || '',
        }));
    }
    return [{ ...EMPTY_JSEA_ROW }];
}

interface JseaSelectFieldProps {
    label: string;
    value: string;
    options: string[];
    onChange: (val: string) => void;
}

const JseaSelectField = ({ label, value, options, onChange }: JseaSelectFieldProps) => {
    const isCustom = value !== '' && !options.includes(value);
    const [manualMode, setManualMode] = useState(isCustom);

    return (
        <div>
            <label className="block text-xs font-semibold text-indigo-950 mb-1.5">
                {label} <span className="text-red-500">*</span>
            </label>
            <select
                value={manualMode ? '__OTHER__' : value}
                onChange={(e) => {
                    if (e.target.value === '__OTHER__') {
                        setManualMode(true);
                        if (options.includes(value)) onChange('');
                    } else {
                        setManualMode(false);
                        onChange(e.target.value);
                    }
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none"
            >
                <option value="">Select</option>
                {options.map((opt) => (
                    <option key={opt} value={opt}>
                        {opt}
                    </option>
                ))}
                <option value="__OTHER__">Lainnya (Isi Manual)...</option>
            </select>
            {manualMode && (
                <input
                    type="text"
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    placeholder={`Isi ${label} secara manual...`}
                    className="mt-2 w-full rounded-lg border border-indigo-300 bg-white px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
                />
            )}
        </div>
    );
};

interface PikSecondStageFormProps {
    initialPayload?: Record<string, any>;
    isLoading?: boolean;
    onSubmit: (comments: string, stepData: Record<string, any>) => Promise<void>;
}

export const PikSecondStageForm = ({
    initialPayload = {},
    isLoading = false,
    onSubmit,
}: PikSecondStageFormProps) => {
    const { addToast } = useToast();
    const initHwp = initialPayload?.hwp || {};
    const initPipa = initialPayload?.pipa || {};

    const [jseaRows, setJseaRows] = useState<JseaRow[]>(() => parseInitialJseaRows(initialPayload));

    const [isHotWork, setIsHotWork] = useState<boolean>(Boolean(initialPayload?.is_hot_work));
    const [hotWorkType, setHotWorkType] = useState<string>(initHwp.hot_work_type || '');
    const [equipment, setEquipment] = useState<string>(initHwp.equipment || '');
    const [fireWatcher, setFireWatcher] = useState<string>(initHwp.fire_watcher || '');
    const [fireExtinguisherReady, setFireExtinguisherReady] = useState<boolean>(
        Boolean(initHwp.fire_extinguisher_ready)
    );

    const [isAlarmDeactivation, setIsAlarmDeactivation] = useState<boolean>(
        Boolean(initialPayload?.is_alarm_deactivation)
    );
    const [systemType, setSystemType] = useState<string>(initPipa.system_type || 'Smoke Detector');
    const [zoneArea, setZoneArea] = useState<string>(initPipa.zone_area || '');
    const [deactivationStart, setDeactivationStart] = useState<string>(initPipa.deactivation_start || '');
    const [deactivationEnd, setDeactivationEnd] = useState<string>(initPipa.deactivation_end || '');
    const [picSecurity, setPicSecurity] = useState<string>(initPipa.pic_security || '');
    const [mitigationNotes, setMitigationNotes] = useState<string>(initPipa.mitigation_notes || '');

    const [comments, setComments] = useState<string>('');

    const updateJseaRow = (index: number, field: keyof JseaRow, value: string) => {
        setJseaRows((prev) => prev.map((row, i) => (i === index ? { ...row, [field]: value } : row)));
    };

    const addJseaRow = () => {
        setJseaRows((prev) => [...prev, { ...EMPTY_JSEA_ROW }]);
    };

    const removeJseaRow = (index: number) => {
        if (jseaRows.length <= 1) return;
        setJseaRows((prev) => prev.filter((_, i) => i !== index));
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        for (let i = 0; i < jseaRows.length; i++) {
            const row = jseaRows[i];
            if (
                !row.process.trim() ||
                !row.aktivitas.trim() ||
                !row.bahaya.trim() ||
                !row.resiko.trim() ||
                !row.alat_pelindung_diri.trim() ||
                !row.metode_pengendalian.trim()
            ) {
                addToast(`Lengkapi seluruh field wajib pada JSEA Row ${i + 1}.`, 'error');
                return;
            }
        }

        if (isHotWork && (!hotWorkType.trim() || !equipment.trim() || !fireWatcher.trim() || !fireExtinguisherReady)) {
            addToast('Lengkapi seluruh field wajib pada Form HWP (termasuk kesiapan APAR).', 'error');
            return;
        }

        if (isAlarmDeactivation && (!systemType.trim() || !zoneArea.trim() || !deactivationStart || !deactivationEnd || !picSecurity.trim())) {
            addToast('Lengkapi seluruh field wajib pada Form PIPA terlebih dahulu.', 'error');
            return;
        }

        const cleanedRows = jseaRows.map((r) => ({
            process: r.process.trim(),
            aktivitas: r.aktivitas.trim(),
            bahaya: r.bahaya.trim(),
            resiko: r.resiko.trim(),
            alat_pelindung_diri: r.alat_pelindung_diri.trim(),
            metode_pengendalian: r.metode_pengendalian.trim(),
            note: r.note.trim(),
        }));

        const stepData: Record<string, any> = {
            jsea: cleanedRows,
            jsa: cleanedRows,
            is_hot_work: isHotWork,
            hwp: isHotWork
                ? {
                    hot_work_type: hotWorkType.trim(),
                    equipment: equipment.trim(),
                    fire_watcher: fireWatcher.trim(),
                    fire_extinguisher_ready: fireExtinguisherReady,
                }
                : null,
            is_alarm_deactivation: isAlarmDeactivation,
            pipa: isAlarmDeactivation
                ? {
                    system_type: systemType.trim(),
                    zone_area: zoneArea.trim(),
                    deactivation_start: deactivationStart,
                    deactivation_end: deactivationEnd,
                    pic_security: picSecurity.trim(),
                    mitigation_notes: mitigationNotes.trim(),
                }
                : null,
        };

        await onSubmit(comments.trim() || 'Submitted JSEA / HWP / PIPA', stepData);
    };

    return (
        <Card className="border-indigo-200 shadow-sm">
            <CardHeader className="bg-indigo-50/70 border-b border-indigo-100">
                <CardTitle className="text-base font-bold text-indigo-950 flex items-center gap-2">
                    <ShieldAlert size={18} className="text-indigo-600" />
                    Form Lanjutan PIK: JSEA {isHotWork ? '+ HWP ' : ''}{isAlarmDeactivation ? '+ PIPA' : ''}
                </CardTitle>
            </CardHeader>
            <CardContent className="p-5">
                <form onSubmit={handleSubmit} className="space-y-6">
                    {/* 1. Entry New JSEA (Multi-row) */}
                    <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                        <h4 className="text-sm font-bold text-indigo-950">Entry New JSEA</h4>

                        <div className="space-y-4">
                            {jseaRows.map((row, idx) => (
                                <div
                                    key={idx}
                                    className="rounded-xl border border-indigo-300 bg-white p-5 space-y-4 shadow-xs"
                                >
                                    <div className="flex items-center justify-between">
                                        <span className="text-sm font-bold text-indigo-600">
                                            Row {idx + 1}
                                        </span>
                                        {jseaRows.length > 1 && (
                                            <button
                                                type="button"
                                                onClick={() => removeJseaRow(idx)}
                                                title={`Hapus Row ${idx + 1}`}
                                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-red-400 text-red-500 hover:bg-red-50 transition-colors"
                                            >
                                                <Trash2 size={15} />
                                            </button>
                                        )}
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                        <JseaSelectField
                                            label="Process"
                                            value={row.process}
                                            options={JSEA_OPTIONS.process}
                                            onChange={(val) => updateJseaRow(idx, 'process', val)}
                                        />
                                        <JseaSelectField
                                            label="Aktivitas"
                                            value={row.aktivitas}
                                            options={JSEA_OPTIONS.aktivitas}
                                            onChange={(val) => updateJseaRow(idx, 'aktivitas', val)}
                                        />
                                        <JseaSelectField
                                            label="Bahaya"
                                            value={row.bahaya}
                                            options={JSEA_OPTIONS.bahaya}
                                            onChange={(val) => updateJseaRow(idx, 'bahaya', val)}
                                        />
                                        <JseaSelectField
                                            label="Resiko"
                                            value={row.resiko}
                                            options={JSEA_OPTIONS.resiko}
                                            onChange={(val) => updateJseaRow(idx, 'resiko', val)}
                                        />
                                        <JseaSelectField
                                            label="Alat Pelindung Diri"
                                            value={row.alat_pelindung_diri}
                                            options={JSEA_OPTIONS.alat_pelindung_diri}
                                            onChange={(val) => updateJseaRow(idx, 'alat_pelindung_diri', val)}
                                        />
                                        <JseaSelectField
                                            label="Metode Pengendalian"
                                            value={row.metode_pengendalian}
                                            options={JSEA_OPTIONS.metode_pengendalian}
                                            onChange={(val) => updateJseaRow(idx, 'metode_pengendalian', val)}
                                        />
                                        <div className="md:col-span-2">
                                            <label className="block text-xs font-semibold text-indigo-950 mb-1.5">
                                                Note
                                            </label>
                                            <textarea
                                                rows={3}
                                                value={row.note}
                                                onChange={(e) => updateJseaRow(idx, 'note', e.target.value)}
                                                placeholder="Please Fill"
                                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none"
                                            />
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>

                        <div className="flex justify-end">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={addJseaRow}
                                className="gap-1.5 border-indigo-900 text-indigo-950 hover:bg-indigo-50"
                            >
                                <Plus size={15} /> Add Row
                            </Button>
                        </div>
                    </div>

                    {/* 2. Pilihan Hot Work -> Form HWP */}
                    <div className="rounded-xl border border-slate-200 p-4 space-y-4 bg-slate-50/50">
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                            <div className="flex items-center gap-2">
                                <Flame size={16} className="text-orange-600" />
                                <span className="text-sm font-bold text-slate-800">
                                    Apakah pekerjaan termasuk Hot Work?
                                </span>
                            </div>
                            <div className="flex gap-2">
                                <button
                                    type="button"
                                    onClick={() => setIsHotWork(false)}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${!isHotWork
                                            ? 'bg-slate-800 text-white border-slate-800'
                                            : 'bg-white text-slate-700 border-slate-300'
                                        }`}
                                >
                                    Tidak
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setIsHotWork(true)}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${isHotWork
                                            ? 'bg-orange-600 text-white border-orange-600'
                                            : 'bg-white text-slate-700 border-slate-300'
                                        }`}
                                >
                                    Ya (Isi Form HWP)
                                </button>
                            </div>
                        </div>

                        {isHotWork && (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-200">
                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                                        Jenis Pekerjaan Panas *
                                    </label>
                                    <input
                                        type="text"
                                        value={hotWorkType}
                                        onChange={(e) => setHotWorkType(e.target.value)}
                                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                                        placeholder="Contoh: Pengelasan / Gerinda / Cutting"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                                        Peralatan yang Digunakan *
                                    </label>
                                    <input
                                        type="text"
                                        value={equipment}
                                        onChange={(e) => setEquipment(e.target.value)}
                                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                                        placeholder="Contoh: Mesin las listrik, gerinda tangan"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                                        Nama Fire Watcher / Pengawas Api *
                                    </label>
                                    <input
                                        type="text"
                                        value={fireWatcher}
                                        onChange={(e) => setFireWatcher(e.target.value)}
                                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                                        placeholder="Nama petugas pengawas api"
                                    />
                                </div>
                                <div className="flex items-center pt-5">
                                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={fireExtinguisherReady}
                                            onChange={(e) => setFireExtinguisherReady(e.target.checked)}
                                            className="rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                                        />
                                        APAR tersedia & area bebas bahan mudah terbakar *
                                    </label>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* 3. Pilihan Penonaktifan Alarm -> Form PIPA */}
                    <div className="rounded-xl border border-slate-200 p-4 space-y-4 bg-slate-50/50">
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                            <div className="flex items-center gap-2">
                                <BellOff size={16} className="text-rose-600" />
                                <span className="text-sm font-bold text-slate-800">
                                    Apakah ada penonaktifan Alarm / Smoke Detector / Emergency Door / Ketinggian?
                                </span>
                            </div>
                            <div className="flex gap-2 shrink-0">
                                <button
                                    type="button"
                                    onClick={() => setIsAlarmDeactivation(false)}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${!isAlarmDeactivation
                                            ? 'bg-slate-800 text-white border-slate-800'
                                            : 'bg-white text-slate-700 border-slate-300'
                                        }`}
                                >
                                    Tidak
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setIsAlarmDeactivation(true)}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${isAlarmDeactivation
                                            ? 'bg-rose-600 text-white border-rose-600'
                                            : 'bg-white text-slate-700 border-slate-300'
                                        }`}
                                >
                                    Ya (Isi Form PIPA)
                                </button>
                            </div>
                        </div>

                        {isAlarmDeactivation && (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-200">
                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                                        Jenis Sistem / Proteksi *
                                    </label>
                                    <select
                                        value={systemType}
                                        onChange={(e) => setSystemType(e.target.value)}
                                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                                    >
                                        <option value="Smoke Detector">Smoke Detector</option>
                                        <option value="Fire Alarm">Fire Alarm</option>
                                        <option value="Emergency Door">Emergency Door</option>
                                        <option value="Alarm Ketinggian">Alarm Ketinggian</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                                        Zona / Area *
                                    </label>
                                    <input
                                        type="text"
                                        value={zoneArea}
                                        onChange={(e) => setZoneArea(e.target.value)}
                                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                                        placeholder="Contoh: Zone 3 - Packing"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                                        Waktu Mulai Penonaktifan *
                                    </label>
                                    <input
                                        type="datetime-local"
                                        value={deactivationStart}
                                        onChange={(e) => setDeactivationStart(e.target.value)}
                                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                                        Waktu Aktif Kembali *
                                    </label>
                                    <input
                                        type="datetime-local"
                                        value={deactivationEnd}
                                        onChange={(e) => setDeactivationEnd(e.target.value)}
                                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                                        PIC Security / Teknisi Pendamping *
                                    </label>
                                    <input
                                        type="text"
                                        value={picSecurity}
                                        onChange={(e) => setPicSecurity(e.target.value)}
                                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                                        placeholder="Nama petugas security/teknisi"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                                        Alasan & Mitigasi Sementara
                                    </label>
                                    <input
                                        type="text"
                                        value={mitigationNotes}
                                        onChange={(e) => setMitigationNotes(e.target.value)}
                                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                                        placeholder="Contoh: Patroli manual tiap 30 menit"
                                    />
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Remarks & Submit */}
                    <div className="space-y-3">
                        <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                                Catatan Tambahan (Opsional)
                            </label>
                            <input
                                type="text"
                                value={comments}
                                onChange={(e) => setComments(e.target.value)}
                                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                                placeholder="Catatan untuk SHO / SPT / Ketua Tanggap Darurat"
                            />
                        </div>
                        <div className="flex justify-end">
                            <Button type="submit" disabled={isLoading} className="bg-indigo-600 hover:bg-indigo-700 text-white">
                                {isLoading ? <Loader2 size={16} className="animate-spin mr-2" /> : <CheckCircle2 size={16} className="mr-2" />}
                                Submit
                            </Button>
                        </div>
                    </div>
                </form>
            </CardContent>
        </Card>
    );
};
