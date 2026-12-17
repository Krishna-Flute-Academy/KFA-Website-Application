'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
    X, Save, Loader2, Upload, Trash2, Plus, Music, Mic,
    FileText, Film, Image as ImageIcon, Link2, BookOpen, RefreshCw, AlertCircle
} from 'lucide-react';
import { supabaseAuth } from '../../lib/supabase-auth';
import RichTextEditor from '../RichTextEditor';
import AudioRecorderWidget from '../AudioRecorderWidget';

export interface EditableCurriculumLesson {
    id: string;
    chapter_id?: string;
    lesson_number?: number;
    title: string;
    description?: string | null;
    material_type?: string | null;
    material_url?: string | null;
    audio_url?: string | null;
    file_name?: string | null;
    file_size?: string | null;
    duration?: string | null;
    link_url?: string | null;
    bullet_points?: string[] | null;
}

interface EditCurriculumMaterialModalProps {
    lesson: EditableCurriculumLesson | null;
    onClose: () => void;
    onSaved: (updatedLesson: EditableCurriculumLesson) => void;
}

const MATERIAL_TYPES = [
    { value: 'text', label: 'Notes / Text', icon: BookOpen },
    { value: 'pdf', label: 'PDF Sheet', icon: FileText },
    { value: 'video', label: 'Video', icon: Film },
    { value: 'image', label: 'Image', icon: ImageIcon },
    { value: 'audio', label: 'Audio', icon: Music },
    { value: 'link', label: 'External Link', icon: Link2 },
] as const;

export default function EditCurriculumMaterialModal({
    lesson,
    onClose,
    onSaved,
}: EditCurriculumMaterialModalProps) {
    const [title, setTitle] = useState('');
    const [description, setDescription] = useState('');
    const [materialType, setMaterialType] = useState('text');
    const [materialUrl, setMaterialUrl] = useState('');
    const [audioUrl, setAudioUrl] = useState('');
    const [fileName, setFileName] = useState('');
    const [fileSize, setFileSize] = useState('');
    const [duration, setDuration] = useState('');
    const [linkUrl, setLinkUrl] = useState('');
    const [bulletPoints, setBulletPoints] = useState<string[]>([]);
    const [newBullet, setNewBullet] = useState('');

    const [uploadProgress, setUploadProgress] = useState<number | null>(null);
    const [audioUploadProgress, setAudioUploadProgress] = useState<number | null>(null);
    const [showAudioRecorder, setShowAudioRecorder] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    const uploadSeqRef = useRef(0);
    const audioUploadSeqRef = useRef(0);

    useEffect(() => {
        if (!lesson) return;
        setTitle(lesson.title || '');
        setDescription(lesson.description || '');
        setMaterialType(lesson.material_type || 'text');
        setMaterialUrl(lesson.material_url || '');
        setAudioUrl(lesson.audio_url || '');
        setFileName(lesson.file_name || '');
        setFileSize(lesson.file_size || '');
        setDuration(lesson.duration || '');
        setLinkUrl(lesson.link_url || '');
        setBulletPoints(Array.isArray(lesson.bullet_points) ? lesson.bullet_points : []);
        setNewBullet('');
        setUploadProgress(null);
        setAudioUploadProgress(null);
        setShowAudioRecorder(false);
        setErrorMsg(null);
    }, [lesson]);

    if (!lesson) return null;

    const formatFileSize = (bytes: number) => {
        if (bytes < 1024) return `${bytes} B`;
        if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
        return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    };

    const detectMaterialType = (file: File) => {
        const mime = (file.type || '').toLowerCase();
        const ext = (file.name.split('.').pop() || '').toLowerCase();
        if (mime.includes('pdf') || ext === 'pdf') return 'pdf';
        if (mime.startsWith('video/') || ['mp4', 'webm', 'mov', 'm4v'].includes(ext)) return 'video';
        if (mime.startsWith('audio/') || ['mp3', 'wav', 'm4a', 'ogg', 'aac'].includes(ext)) return 'audio';
        if (mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'].includes(ext)) return 'image';
        return 'text';
    };

    const uploadPrimaryFile = async (file: File) => {
        setErrorMsg(null);
        const mappedType = detectMaterialType(file);
        if (mappedType === 'audio') {
            await uploadAudioFile(file);
            return;
        }

        const seq = ++uploadSeqRef.current;
        setUploadProgress(25);
        try {
            const fileExt = file.name.split('.').pop() || 'bin';
            const randomName = `${Math.random().toString(36).substring(2, 12)}_${Date.now()}.${fileExt}`;
            const filePath = `materials/${randomName}`;

            setUploadProgress(55);
            const { error: uploadError } = await supabaseAuth.storage
                .from('inventory_materials')
                .upload(filePath, file);

            if (uploadError) throw uploadError;
            if (seq !== uploadSeqRef.current) return;

            setUploadProgress(85);
            const { data: { publicUrl } } = supabaseAuth.storage
                .from('inventory_materials')
                .getPublicUrl(filePath);

            if (seq !== uploadSeqRef.current) return;
            const friendlySize = formatFileSize(file.size);
            setUploadProgress(100);
            setMaterialType(mappedType);
            setMaterialUrl(publicUrl);
            setFileName(file.name);
            setFileSize(friendlySize);
            setDuration(`${mappedType.toUpperCase()} • ${friendlySize}`);
            setTimeout(() => {
                if (seq === uploadSeqRef.current) setUploadProgress(null);
            }, 300);
        } catch (err: any) {
            console.error('Material upload error:', err);
            if (seq === uploadSeqRef.current) {
                setUploadProgress(null);
                setErrorMsg(err?.message || 'Failed to upload material file. Existing attachment was kept.');
            }
        }
    };

    const uploadAudioFile = async (file: File) => {
        setErrorMsg(null);
        const seq = ++audioUploadSeqRef.current;
        setAudioUploadProgress(25);
        try {
            const fileExt = file.name.split('.').pop() || (file.type.includes('ogg') ? 'ogg' : file.type.includes('mp4') ? 'm4a' : 'webm');
            const randomName = `audio_${Math.random().toString(36).substring(2, 12)}_${Date.now()}.${fileExt}`;
            const filePath = `materials/${randomName}`;

            setAudioUploadProgress(55);
            const { error: uploadError } = await supabaseAuth.storage
                .from('inventory_materials')
                .upload(filePath, file);

            if (uploadError) throw uploadError;
            if (seq !== audioUploadSeqRef.current) return;

            setAudioUploadProgress(85);
            const { data: { publicUrl } } = supabaseAuth.storage
                .from('inventory_materials')
                .getPublicUrl(filePath);

            if (seq !== audioUploadSeqRef.current) return;
            setAudioUploadProgress(100);
            setAudioUrl(publicUrl);
            setShowAudioRecorder(false);
            setTimeout(() => {
                if (seq === audioUploadSeqRef.current) setAudioUploadProgress(null);
            }, 300);
        } catch (err: any) {
            console.error('Audio upload error:', err);
            if (seq === audioUploadSeqRef.current) {
                setAudioUploadProgress(null);
                setErrorMsg(err?.message || 'Failed to upload audio guide. Existing audio was kept.');
            }
        }
    };

    const handleAddBullet = () => {
        const trimmed = newBullet.trim();
        if (!trimmed) return;
        setBulletPoints(prev => [...prev, trimmed]);
        setNewBullet('');
    };

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        const trimmedTitle = title.trim();
        if (!trimmedTitle) {
            setErrorMsg('Topic title is required.');
            return;
        }
        if (uploadProgress !== null || audioUploadProgress !== null) {
            setErrorMsg('Please wait for the file upload to finish before saving.');
            return;
        }

        setIsSaving(true);
        setErrorMsg(null);

        try {
            const cleanedBullets = bulletPoints.map(b => b.trim()).filter(Boolean);
            const updatePayload = {
                title: trimmedTitle,
                description: description || null,
                material_type: materialType || 'text',
                material_url: materialUrl.trim() || null,
                audio_url: audioUrl.trim() || null,
                file_name: fileName.trim() || null,
                file_size: fileSize.trim() || null,
                duration: duration.trim() || null,
                link_url: linkUrl.trim() || null,
                bullet_points: cleanedBullets,
            };

            const { data, error } = await supabaseAuth
                .from('course_lessons')
                .update(updatePayload)
                .eq('id', lesson.id)
                .select('id, chapter_id, lesson_number, title, description, material_type, material_url, audio_url, file_name, file_size, duration, link_url, bullet_points')
                .single();

            if (error) throw error;

            onSaved((data || { ...lesson, ...updatePayload }) as EditableCurriculumLesson);
            onClose();
        } catch (err: any) {
            console.error('Error updating curriculum material:', err);
            setErrorMsg(err?.message || 'Failed to update material. Please verify permissions and try again.');
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <div className="fixed inset-0 z-[550] flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-2xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200">
                {/* Header */}
                <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/30 shrink-0">
                    <div className="text-left min-w-0">
                        <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white tracking-tight truncate">
                            Edit Curriculum Material
                        </h3>
                        <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-0.5">
                            Updates master Inventory Library &amp; syncs across all classrooms
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={isSaving}
                        className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
                        aria-label="Close modal"
                    >
                        <X className="w-5 h-5" />
                    </button>
                </div>

                {/* Live Sync Notice */}
                <div className="px-5 sm:px-6 py-2.5 bg-amber-50/80 dark:bg-amber-950/30 border-b border-amber-200/70 dark:border-amber-800/40 flex items-center gap-2 text-left shrink-0">
                    <RefreshCw className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                    <p className="text-[11px] font-semibold text-amber-900 dark:text-amber-200 leading-snug">
                        Changes made here update the master topic in <span className="font-black">Inventory Library</span> and reflect immediately in every classroom using this topic.
                    </p>
                </div>

                {/* Form Body */}
                <form onSubmit={handleSave} className="flex flex-col flex-1 min-h-0">
                    <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-5 text-left">
                        {errorMsg && (
                            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/50 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-start gap-2">
                                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                                <span>{errorMsg}</span>
                            </div>
                        )}

                        {/* Topic Title */}
                        <div>
                            <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                                Topic Title *
                            </label>
                            <input
                                type="text"
                                required
                                value={title}
                                onChange={(e) => setTitle(e.target.value)}
                                placeholder="e.g., Alankar 1 — Sa Re Ga Ma"
                                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#ecb613]/50 focus:border-[#ecb613]"
                            />
                        </div>

                        {/* Rich Text Description */}
                        <div>
                            <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                                Lesson Overview / Notes
                            </label>
                            <RichTextEditor
                                value={description}
                                onChange={setDescription}
                                placeholder="Write study instructions, sargam notation, or practice tips..."
                            />
                        </div>

                        {/* Learning Objectives / Bullet Points */}
                        <div>
                            <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                                Learning Objectives / Bullet Points
                            </label>
                            <div className="space-y-2">
                                {bulletPoints.map((pt, idx) => (
                                    <div key={idx} className="flex items-center gap-2">
                                        <input
                                            type="text"
                                            value={pt}
                                            onChange={(e) => {
                                                const next = [...bulletPoints];
                                                next[idx] = e.target.value;
                                                setBulletPoints(next);
                                            }}
                                            className="flex-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-[#ecb613]/40"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setBulletPoints(prev => prev.filter((_, i) => i !== idx))}
                                            className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                                            title="Remove point"
                                        >
                                            <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                    </div>
                                ))}
                                <div className="flex items-center gap-2">
                                    <input
                                        type="text"
                                        value={newBullet}
                                        onChange={(e) => setNewBullet(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                                e.preventDefault();
                                                handleAddBullet();
                                            }
                                        }}
                                        placeholder="Add a key objective and press Enter..."
                                        className="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-[#ecb613]/40"
                                    />
                                    <button
                                        type="button"
                                        onClick={handleAddBullet}
                                        className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                                    >
                                        <Plus className="w-3.5 h-3.5" />
                                        Add
                                    </button>
                                </div>
                            </div>
                        </div>

                        {/* Material Type & Attachment */}
                        <div className="p-4 rounded-2xl bg-slate-50/70 dark:bg-slate-800/30 border border-slate-200/80 dark:border-slate-800 space-y-3.5">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                                <label className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                                    Primary Material Attachment
                                </label>
                                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#ecb613] hover:bg-amber-500 text-slate-950 text-xs font-bold cursor-pointer transition-colors shadow-xs">
                                    <Upload className="w-3.5 h-3.5" />
                                    <span>Upload File</span>
                                    <input
                                        type="file"
                                        accept=".pdf,image/*,video/*,audio/*"
                                        className="hidden"
                                        onChange={async (e) => {
                                            const file = e.target.files?.[0];
                                            if (file) await uploadPrimaryFile(file);
                                            if (e.target) e.target.value = '';
                                        }}
                                    />
                                </label>
                            </div>

                            {uploadProgress !== null && (
                                <div className="w-full bg-slate-200 dark:bg-slate-700 rounded-full h-1.5 overflow-hidden">
                                    <div className="bg-[#ecb613] h-1.5 transition-all duration-300" style={{ width: `${uploadProgress}%` }} />
                                </div>
                            )}

                            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                                {MATERIAL_TYPES.map((mt) => {
                                    const Icon = mt.icon;
                                    const active = materialType === mt.value;
                                    return (
                                        <button
                                            key={mt.value}
                                            type="button"
                                            onClick={() => setMaterialType(mt.value)}
                                            className={`px-2 py-2 rounded-xl border text-[11px] font-bold flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${
                                                active
                                                    ? 'bg-amber-50 dark:bg-amber-500/15 border-[#ecb613] text-amber-800 dark:text-[#ecb613]'
                                                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                                            }`}
                                        >
                                            <Icon className="w-3.5 h-3.5" />
                                            <span className="truncate max-w-full">{mt.label}</span>
                                        </button>
                                    );
                                })}
                            </div>

                            <div className="flex items-center gap-2">
                                <input
                                    type="url"
                                    value={materialUrl}
                                    onChange={(e) => setMaterialUrl(e.target.value)}
                                    placeholder="Material URL (PDF, YouTube, Video, Image, or uploaded file link)"
                                    className="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-[#ecb613]/40"
                                />
                                {materialUrl && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setMaterialUrl('');
                                            setFileName('');
                                            setFileSize('');
                                            setDuration('');
                                        }}
                                        className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
                                        title="Clear material URL"
                                    >
                                        <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                )}
                            </div>
                            {fileName && (
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate">
                                    Attached: <span className="font-bold text-slate-700 dark:text-slate-200">{fileName}</span> {fileSize ? `(${fileSize})` : ''}
                                </p>
                            )}
                        </div>

                        {/* Voice Guide / Audio Track */}
                        <div className="p-4 rounded-2xl bg-amber-50/50 dark:bg-amber-950/15 border border-amber-200/70 dark:border-amber-800/40 space-y-3">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                                <label className="text-[11px] font-extrabold uppercase tracking-wider text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
                                    <Music className="w-3.5 h-3.5" />
                                    Teacher Voice / Audio Guide
                                </label>
                                <div className="flex items-center gap-1.5">
                                    <button
                                        type="button"
                                        onClick={() => setShowAudioRecorder(prev => !prev)}
                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 text-xs font-bold hover:bg-amber-100/60 cursor-pointer"
                                    >
                                        <Mic className="w-3.5 h-3.5" />
                                        {showAudioRecorder ? 'Hide Recorder' : 'Record'}
                                    </button>
                                    <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
                                        <Upload className="w-3.5 h-3.5" />
                                        Upload Audio
                                        <input
                                            type="file"
                                            accept="audio/*"
                                            className="hidden"
                                            onChange={async (e) => {
                                                const file = e.target.files?.[0];
                                                if (file) await uploadAudioFile(file);
                                                if (e.target) e.target.value = '';
                                            }}
                                        />
                                    </label>
                                </div>
                            </div>

                            {audioUploadProgress !== null && (
                                <div className="w-full bg-amber-200/60 dark:bg-slate-700 rounded-full h-1.5 overflow-hidden">
                                    <div className="bg-amber-500 h-1.5 transition-all duration-300" style={{ width: `${audioUploadProgress}%` }} />
                                </div>
                            )}

                            {showAudioRecorder && (
                                <AudioRecorderWidget
                                    onAudioRecorded={async (recordedFile: File) => {
                                        await uploadAudioFile(recordedFile);
                                        setShowAudioRecorder(false);
                                    }}
                                    onCancel={() => setShowAudioRecorder(false)}
                                    label="Record Audio Guide"
                                />
                            )}

                            {audioUrl && (
                                <div className="flex items-center gap-2">
                                    <audio controls src={audioUrl} className="flex-1 h-8" preload="metadata" />
                                    <button
                                        type="button"
                                        onClick={() => setAudioUrl('')}
                                        className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer shrink-0"
                                        title="Remove audio guide"
                                    >
                                        <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            )}
                        </div>

                        {/* External Link URL */}
                        <div>
                            <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                                Additional Reference Link (Optional)
                            </label>
                            <input
                                type="url"
                                value={linkUrl}
                                onChange={(e) => setLinkUrl(e.target.value)}
                                placeholder="https://..."
                                className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-[#ecb613]/40"
                            />
                        </div>
                    </div>

                    {/* Footer Actions */}
                    <div className="px-5 sm:px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/30 flex items-center justify-end gap-2.5 shrink-0">
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={isSaving}
                            className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={isSaving || uploadProgress !== null || audioUploadProgress !== null}
                            className="px-5 py-2.5 rounded-xl bg-[#ecb613] hover:bg-amber-500 text-slate-950 text-xs font-black inline-flex items-center gap-1.5 shadow-sm transition-all cursor-pointer disabled:opacity-50"
                        >
                            {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                            {isSaving ? 'Saving to Inventory...' : 'Save & Sync to Inventory'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
