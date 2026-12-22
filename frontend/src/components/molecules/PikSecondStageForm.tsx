import { useState } from 'react';
import { ShieldAlert, Flame, BellOff, CheckCircle2, Loader2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/atoms/Card';
import { Button } from '@/components/atoms/Button';
import { Badge } from '@/components/atoms/Badge';
import { useToast } from '@/context/ToastContext';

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
    const initJsa = initialPayload?.jsa || initialPayload?.jsea || {};
    const initHwp = initialPayload?.hwp || {};
    const initPipa = initialPayload?.pipa || {};

    const [activityName, setActivityName] = useState<string>(initJsa.activity_name || '');
    const [workLocation, setWorkLocation] = useState<string>(initJsa.work_location || '');
    const [startDate, setStartDate] = useState<string>(initJsa.start_date || '');
    const [endDate, setEndDate] = useState<string>(initJsa.end_date || '');
    const [hazards, setHazards] = useState<string>(initJsa.hazards || '');
    const [ppeAndControls, setPpeAndControls] = useState<string>(initJsa.ppe_and_controls || '');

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

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        if (!activityName.trim() || !workLocation.trim() || !startDate || !endDate || !hazards.trim() || !ppeAndControls.trim()) {
            addToast('Lengkapi seluruh field wajib pada Form JSA terlebih dahulu.', 'error');
            return;
        }

        if (isHotWork && (!hotWorkType.trim() || !equipment.trim() || !fireWatcher.trim() || !fireExtinguisherReady)) {
            addToast('Lengkapi seluruh field wajib pada Form HWP (termasuk kesiapan APAR).', 'error');
            return;
        }

        if (isAlarmDeactivation && (!systemType.trim() || !zoneArea.trim() || !deactivationStart || !deactivationEnd || !picSecurity.trim())) {
            addToast('Lengkapi seluruh field wajib pada Form PIPA terlebih dahulu.', 'error');
            return;
        }

        const stepData: Record<string, any> = {
            jsa: {
                activity_name: activityName.trim(),
                work_location: workLocation.trim(),
                start_date: startDate,
                end_date: endDate,
                hazards: hazards.trim(),
                ppe_and_controls: ppeAndControls.trim(),
            },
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

        await onSubmit(comments.trim() || 'Submitted JSA / HWP / PIPA', stepData);
    };

    return (
        <Card className="border-indigo-200 shadow-sm">
            <CardHeader className="bg-indigo-50/70 border-b border-indigo-100">
                <CardTitle className="text-base font-bold text-indigo-950 flex items-center gap-2">
                    <ShieldAlert size={18} className="text-indigo-600" />
                    Form JSEA {isHotWork ? '+ HWP ' : ''}{isAlarmDeactivation ? '+ PIPA' : ''}
                </CardTitle>
            </CardHeader>
            <CardContent className="p-5">
                <form onSubmit={handleSubmit} className="space-y-6">
                    {/* 1. Form JSA */}
                    <div className="space-y-4">
                        <div className="flex items-center justify-between">
                            <h4 className="text-sm font-bold text-slate-800">1. Form JSA (Job Safety Analysis)</h4>
                            <Badge variant="info">Wajib</Badge>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div>
                                <label className="block text-xs font-semibold text-slate-700 mb-1">
                                    Nama Pekerjaan / Aktivitas *
                                </label>
                                <input
                                    type="text"
                                    value={activityName}
                                    onChange={(e) => setActivityName(e.target.value)}
                                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                                    placeholder="Contoh: Perbaikan pipa & instalasi panel"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold text-slate-700 mb-1">
                                    Lokasi Kerja *
                                </label>
                                <input
                                    type="text"
                                    value={workLocation}
                                    onChange={(e) => setWorkLocation(e.target.value)}
                                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                                    placeholder="Contoh: Gudang Line 2"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold text-slate-700 mb-1">
                                    Tanggal Mulai *
                                </label>
                                <input
                                    type="date"
                                    value={startDate}
                                    onChange={(e) => setStartDate(e.target.value)}
                                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold text-slate-700 mb-1">
                                    Tanggal Selesai *
                                </label>
                                <input
                                    type="date"
                                    value={endDate}
                                    onChange={(e) => setEndDate(e.target.value)}
                                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                                />
                            </div>
                            <div className="md:col-span-2">
                                <label className="block text-xs font-semibold text-slate-700 mb-1">
                                    Potensi Bahaya / Risiko *
                                </label>
                                <textarea
                                    rows={2}
                                    value={hazards}
                                    onChange={(e) => setHazards(e.target.value)}
                                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                                    placeholder="Uraikan potensi bahaya di area kerja..."
                                />
                            </div>
                            <div className="md:col-span-2">
                                <label className="block text-xs font-semibold text-slate-700 mb-1">
                                    Pengendalian Risiko & APD Wajib *
                                </label>
                                <textarea
                                    rows={2}
                                    value={ppeAndControls}
                                    onChange={(e) => setPpeAndControls(e.target.value)}
                                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                                    placeholder="Contoh: Helm safety, sepatu safety, sarung tangan, barricade area..."
                                />
                            </div>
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
                                Submit Form Lanjutan
                            </Button>
                        </div>
                    </div>
                </form>
            </CardContent>
        </Card>
    );
};

export const PikSecondStageSummary = ({ payload }: { payload?: Record<string, any> }) => {
    if (!payload?.jsa) return null;
    const jsa = payload.jsa;
    const hwp = payload.hwp;
    const pipa = payload.pipa;

    return (
        <Card className="border-slate-200 shadow-sm">
            <CardHeader className="bg-slate-50 border-b border-slate-100">
                <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
                    <ShieldAlert size={16} className="text-indigo-600" />
                    Data Form Lanjutan PIK (JSA / HWP / PIPA)
                </CardTitle>
            </CardHeader>
            <CardContent className="p-4 space-y-4 text-sm">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div><span className="text-xs text-slate-500 block">Aktivitas (JSA)</span><strong>{jsa.activity_name}</strong></div>
                    <div><span className="text-xs text-slate-500 block">Lokasi</span><strong>{jsa.work_location}</strong></div>
                    <div><span className="text-xs text-slate-500 block">Periode</span><strong>{jsa.start_date} s/d {jsa.end_date}</strong></div>
                    <div><span className="text-xs text-slate-500 block">APD & Pengendalian</span><strong>{jsa.ppe_and_controls}</strong></div>
                    <div className="md:col-span-2"><span className="text-xs text-slate-500 block">Potensi Bahaya</span><strong>{jsa.hazards}</strong></div>
                </div>

                {payload.is_hot_work && hwp && (
                    <div className="rounded-lg border border-orange-200 bg-orange-50/50 p-3 grid grid-cols-1 md:grid-cols-2 gap-2">
                        <div className="md:col-span-2 font-bold text-orange-900 text-xs flex items-center gap-1.5">
                            <Flame size={14} /> Form HWP (Hot Work Permit)
                        </div>
                        <div><span className="text-xs text-slate-500 block">Jenis Pekerjaan</span><strong>{hwp.hot_work_type}</strong></div>
                        <div><span className="text-xs text-slate-500 block">Peralatan</span><strong>{hwp.equipment}</strong></div>
                        <div><span className="text-xs text-slate-500 block">Fire Watcher</span><strong>{hwp.fire_watcher}</strong></div>
                        <div><span className="text-xs text-slate-500 block">APAR & Area Siap</span><strong>{hwp.fire_extinguisher_ready ? 'Ya' : 'Tidak'}</strong></div>
                    </div>
                )}

                {payload.is_alarm_deactivation && pipa && (
                    <div className="rounded-lg border border-rose-200 bg-rose-50/50 p-3 grid grid-cols-1 md:grid-cols-2 gap-2">
                        <div className="md:col-span-2 font-bold text-rose-900 text-xs flex items-center gap-1.5">
                            <BellOff size={14} /> Form PIPA (Penonaktifan Alarm / Proteksi)
                        </div>
                        <div><span className="text-xs text-slate-500 block">Sistem</span><strong>{pipa.system_type}</strong></div>
                        <div><span className="text-xs text-slate-500 block">Zona / Area</span><strong>{pipa.zone_area}</strong></div>
                        <div><span className="text-xs text-slate-500 block">Jadwal Nonaktif</span><strong>{pipa.deactivation_start} s/d {pipa.deactivation_end}</strong></div>
                        <div><span className="text-xs text-slate-500 block">PIC Security</span><strong>{pipa.pic_security}</strong></div>
                        {pipa.mitigation_notes && (
                            <div className="md:col-span-2"><span className="text-xs text-slate-500 block">Mitigasi</span><strong>{pipa.mitigation_notes}</strong></div>
                        )}
                    </div>
                )}
            </CardContent>
        </Card>
    );
};
