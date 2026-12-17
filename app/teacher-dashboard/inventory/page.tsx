'use client';

import React, { useEffect, useState, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { supabaseAuth } from '../../../src/lib/supabase-auth';
import { 
    Loader2, 
    ChevronRight, 
    ChevronDown, 
    Plus, 
    Edit2, 
    Trash2, 
    Play, 
    FileText, 
    Video, 
    Music, 
    Link2, 
    Image as ImageIcon, 
    ExternalLink, 
    X, 
    Save, 
    UploadCloud, 
    Globe, 
    Sparkles, 
    PlusCircle,
    CheckSquare,
    BookOpen,
    HelpCircle,
    Keyboard,
    Users,
    Award,
    Trophy,
    Calendar,
    ArrowLeft,
    ArrowRight,
    GripVertical,
    CloudLightning,
    CloudRain,
    RefreshCw,
    Database,
    Zap,
    Download,
    Mic,
    ChevronsDown,
    ChevronsUp,
    Search,
    Layers,
    Compass
} from 'lucide-react';
import TeacherSidebar from '../../../src/components/TeacherSidebar';
import TeacherHeader from '../../../src/components/TeacherHeader';
import RichTextEditor from '../../../src/components/RichTextEditor';
import SecureCurriculumMaterial from '../../../src/components/SecureCurriculumMaterial';
import AudioRecorderWidget from '../../../src/components/AudioRecorderWidget';
import { 
    CourseCategory,
    CourseModule, 
    CourseChapter, 
    CourseLesson,
    INITIAL_CATEGORIES,
    INITIAL_MODULES,
    INITIAL_CHAPTERS,
    INITIAL_LESSONS
} from './initial-data';

import { stripHtml, sanitizeHtml } from '../../../src/lib/text-utils';
import { getCurriculumMediaInfo } from '../../../src/lib/curriculum-media';

const cleanChapterTitle = (title: string) =>
    (title || '').replace(/^\s*Chapter\s*[-:]?\s*\d+\s*[-:]?\s*/i, '').trim();

export default function InventoryLibrary() {
    const router = useRouter();
    
    // Auth & Status States
    const [loading, setLoading] = useState(true);
    const [teacherProfile, setTeacherProfile] = useState<{ id: string; name: string; email: string; phone?: string | null; role?: string; profile_pic_url?: string | null } | null>(null);
    const [searchQuery, setSearchQuery] = useState('');
    
    // Core Data States
    const [categories, setCategories] = useState<CourseCategory[]>([]);
    const [modules, setModules] = useState<CourseModule[]>([]);
    const [chapters, setChapters] = useState<CourseChapter[]>([]);
    const [lessons, setLessons] = useState<CourseLesson[]>([]);
    
    // Navigation & Selected States
    const [currentView, setCurrentView] = useState<'landing' | 'dashboard'>('landing');
    const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>('all');
    const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({});
    const [expandedModules, setExpandedModules] = useState<Record<string, boolean>>({});
    const [selectedModuleId, setSelectedModuleId] = useState<string>('a1b2c3d4-e5f6-7a8b-9c0d-1e2f3a4b5c6d');
    const [expandedChapters, setExpandedChapters] = useState<Record<string, boolean>>({});
    const [levelSearchQuery, setLevelSearchQuery] = useState('');
    const [accordionMode, setAccordionMode] = useState(false);
    const [highlightedChapterId, setHighlightedChapterId] = useState<string | null>(null);
    const [draggedChapterId, setDraggedChapterId] = useState<string | null>(null);
    const [draggedLessonId, setDraggedLessonId] = useState<string | null>(null);
    const [dragOverChapterId, setDragOverChapterId] = useState<string | null>(null);
    const [isSavingSequence, setIsSavingSequence] = useState(false);
    
    // Recycle Bin & Undo deletion states
    const [trashLessons, setTrashLessons] = useState<CourseLesson[]>([]);
    const [trashChapters, setTrashChapters] = useState<CourseChapter[]>([]);
    const [activeTrashTab, setActiveTrashTab] = useState<'topics' | 'chapters'>('topics');
    const [showTrashModal, setShowTrashModal] = useState(false);
    const [undoLessonId, setUndoLessonId] = useState<string | null>(null);
    const [undoChapterId, setUndoChapterId] = useState<string | null>(null);
    
    // DB Mode Status
    const [isUsingFallback, setIsUsingFallback] = useState(false);
    
    // Sync Backup Widget States
    const [isSyncing, setIsSyncing] = useState(false);
    const [lastSyncedText, setLastSyncedText] = useState('Synced just now');

    // Live DB Stats
    const [activeStudentsCount, setActiveStudentsCount] = useState(14);
    const [studentProgressRecords, setStudentProgressRecords] = useState<{ lesson_id: string; status: string }[]>([]);
    
    // Modals & Form States
    const [activeModal, setActiveModal] = useState<'chapter' | 'lesson' | 'module' | 'category' | null>(null);
    const [editingItem, setEditingItem] = useState<any | null>(null);
    
    // Form Inputs
    const [moduleForm, setModuleForm] = useState({ title: '', category: '', description: '', module_number: 1 });
    const [categoryForm, setCategoryForm] = useState({ oldName: '', newName: '' });
    const [chapterForm, setChapterForm] = useState({ title: '', description: '', chapter_number: 1, module_id: '' });
    const [lessonForm, setLessonForm] = useState({
        title: '', 
        description: '', 
        lesson_number: 1, 
        material_type: 'file', // 'file' | 'image' | 'pdf' | 'audio' | 'video'
        material_url: '', 
        audio_url: '',
        file_name: '', 
        file_size: '', 
        duration: '',
        link_url: '',
        chapter_id: '',
        bullet_points_text: ''
    });

    
    // File Upload Progress State
    const [uploadProgress, setUploadProgress] = useState<number | null>(null);
    const [audioUploadProgress, setAudioUploadProgress] = useState<number | null>(null);
    const uploadSeqRef = useRef(0);
    const audioUploadSeqRef = useRef(0);

    // In-browser Audio Recorder State
    const [showAudioRecorder, setShowAudioRecorder] = useState(false);
    
    // Media Play Preview overlay state
    const [mediaPreview, setMediaPreview] = useState<{ type: string; url: string; title: string } | null>(null);

    // Topic Preview Modal State
    const [selectedLessonPreview, setSelectedLessonPreview] = useState<CourseLesson | null>(null);

    // Initial Fetch & Auth Verify
    useEffect(() => {
        const localTrash = localStorage.getItem('kfa_trash_lessons');
        if (localTrash) {
            try {
                setTrashLessons(JSON.parse(localTrash));
            } catch (e) {
                console.error('Error parsing trash lessons:', e);
            }
        }

        const localTrashChaps = localStorage.getItem('kfa_trash_chapters');
        if (localTrashChaps) {
            try {
                setTrashChapters(JSON.parse(localTrashChaps));
            } catch (e) {
                console.error('Error parsing trash chapters:', e);
            }
        }

        const fetchAuthAndData = async () => {
            try {
                const { data: { session } } = await supabaseAuth.auth.getSession();
                if (!session) {
                    router.push('/login?type=teacher');
                    return;
                }
                const { data: profile } = await supabaseAuth
                    .from('users')
                    .select('id, name, email, phone, role, profile_pic_url')
                    .eq('id', session.user.id)
                    .single();

                if (profile?.role !== 'teacher' && profile?.role !== 'admin') {
                    router.push('/');
                    return;
                }

                setTeacherProfile({ id: profile.id, name: profile.name, email: profile.email, phone: profile.phone, role: profile.role, profile_pic_url: profile.profile_pic_url });
                
                // Load Curriculum details dynamically from live Supabase tables
                await loadDatabaseData();
            } catch (err) {
                console.error('Failed to query database. Enabling offline local storage fallback mode:', err);
                enableLocalFallback();
            } finally {
                setLoading(false);
            }
        };
        fetchAuthAndData();
    }, [router]);

    // Query active Supabase tables dynamically in parallel
    const loadDatabaseData = async () => {
        let loadedCats = INITIAL_CATEGORIES;
        try {
            const categoriesReq = supabaseAuth.from('course_categories').select('*').order('category_order', { ascending: true });
            const modulesReq = supabaseAuth.from('course_modules').select('*').order('module_number', { ascending: true });
            const chaptersReq = supabaseAuth.from('course_chapters').select('*').order('chapter_number', { ascending: true });
            const lessonsReq = supabaseAuth.from('course_lessons').select('id, chapter_id, lesson_number, title, description, material_type, material_url, audio_url, file_name, bullet_points, link_url, duration, file_size').order('lesson_number', { ascending: true });
            const studentCountReq = supabaseAuth.from('users').select('*', { count: 'exact', head: true }).or('role.eq.student,role.eq.pending,role.eq.mentor');
            const progressReq = supabaseAuth.from('student_topic_progress').select('lesson_id, status').eq('status', 'completed');

            const [
                { data: dbCategories },
                { data: dbModules, error: modErr },
                { data: dbChapters },
                { data: dbLessons },
                { count: studentCount },
                { data: progressRecords }
            ] = await Promise.all([
                categoriesReq,
                modulesReq,
                chaptersReq,
                lessonsReq,
                studentCountReq,
                progressReq
            ]);

            if (dbCategories && dbCategories.length > 0) {
                loadedCats = dbCategories;
            }
            setCategories(loadedCats);

            if (modErr) {
                throw new Error('Supabase tables course_modules query failed.');
            }

            if (dbModules && dbModules.length > 0) {
                setModules(dbModules);
                const cleanedChapters = (dbChapters || []).map(chapter => ({ ...chapter, title: cleanChapterTitle(chapter.title) }));
                setChapters(cleanedChapters);
                setLessons(dbLessons || []);

                const titlesToClean = (dbChapters || []).filter(chapter => cleanChapterTitle(chapter.title) !== chapter.title);
                if (titlesToClean.length > 0) {
                    Promise.all(titlesToClean.map(chapter =>
                        supabaseAuth.from('course_chapters').update({ title: cleanChapterTitle(chapter.title) }).eq('id', chapter.id)
                    )).catch(err => console.warn('Background title cleanup warning:', err));
                }
                
                // Auto expand the first chapter of active module by default
                if (dbChapters && dbChapters.length > 0) {
                    const firstChap = dbChapters.find(c => c.module_id === selectedModuleId);
                    if (firstChap) {
                        setExpandedChapters({ [firstChap.id]: true });
                    }
                }
                
                if (studentCount !== null && studentCount !== undefined) {
                    setActiveStudentsCount(studentCount);
                }

                if (progressRecords) {
                    setStudentProgressRecords(progressRecords);
                }
            }

            setIsUsingFallback(false);
        } catch (err) {
            console.warn('Failed to query course data, using fallbacks:', err);
        }
    };

    // Database Auto-seeding
    const seedSupabaseTables = async () => {
        try {
            await supabaseAuth.from('course_modules').insert(INITIAL_MODULES);
            await supabaseAuth.from('course_chapters').insert(INITIAL_CHAPTERS);
            await supabaseAuth.from('course_lessons').insert(INITIAL_LESSONS);
            
            // Reload seedings
            const { data: dbModules } = await supabaseAuth.from('course_modules').select('*').order('module_number', { ascending: true });
            const { data: dbChapters } = await supabaseAuth.from('course_chapters').select('*').order('chapter_number', { ascending: true });
            const { data: dbLessons } = await supabaseAuth.from('course_lessons').select('id, chapter_id, lesson_number, title, description, material_type, material_url, audio_url, file_name, bullet_points, link_url, duration, file_size').order('lesson_number', { ascending: true });
            
            if (dbModules) setModules(dbModules);
            if (dbChapters) setChapters(dbChapters || []);
            if (dbLessons) setLessons(dbLessons || []);
            
            if (dbChapters && dbChapters.length > 0) {
                const firstChap = dbChapters.find(c => c.module_id === selectedModuleId);
                if (firstChap) {
                    setExpandedChapters({ [firstChap.id]: true });
                }
            }
            setIsUsingFallback(false);
        } catch (err) {
            console.error('Seeding database tables failed:', err);
            enableLocalFallback();
        }
    };

    // Offline interactive mode fallback using localStorage
    const enableLocalFallback = () => {
        setIsUsingFallback(true);
        setActiveStudentsCount(14);
        setStudentProgressRecords([]);
        const localMods = localStorage.getItem('kfa_modules');
        const localChaps = localStorage.getItem('kfa_chapters');
        const localLess = localStorage.getItem('kfa_lessons');

        let parsedLess: CourseLesson[] = [];
        try {
            parsedLess = localLess ? JSON.parse(localLess) : [];
        } catch (e) {
            parsedLess = [];
        }

        // Force reload/migration to the comprehensive custom structure if legacy seed is detected
        const hasLegacySeed = !localChaps || !localChaps.includes('Introduction to the Indian bamboo flute') || !localLess || parsedLess.length !== 30;
        
        const localCats = localStorage.getItem('kfa_categories');
        if (localCats) {
            setCategories(JSON.parse(localCats));
        } else {
            setCategories(INITIAL_CATEGORIES);
            localStorage.setItem('kfa_categories', JSON.stringify(INITIAL_CATEGORIES));
        }

        if (localMods && localChaps && localLess && !hasLegacySeed) {
            setModules(JSON.parse(localMods));
            setChapters(JSON.parse(localChaps));
            setLessons(parsedLess);
            
            const firstChap = JSON.parse(localChaps).find((c: any) => c.module_id === selectedModuleId);
            if (firstChap) {
                setExpandedChapters({ [firstChap.id]: true });
            }
        } else {
            setModules(INITIAL_MODULES);
            setChapters(INITIAL_CHAPTERS);
            setLessons(INITIAL_LESSONS);
            
            localStorage.setItem('kfa_modules', JSON.stringify(INITIAL_MODULES));
            localStorage.setItem('kfa_chapters', JSON.stringify(INITIAL_CHAPTERS));
            localStorage.setItem('kfa_lessons', JSON.stringify(INITIAL_LESSONS));
            
            const firstChap = INITIAL_CHAPTERS.find(c => c.module_id === selectedModuleId);
            if (firstChap) {
                setExpandedChapters({ [firstChap.id]: true });
            }
        }
    };

    // Offline Local storage saver
    const persistLocalData = (newMods: CourseModule[], newChaps: CourseChapter[], newLess: CourseLesson[]) => {
        setModules(newMods);
        setChapters(newChaps);
        setLessons(newLess);
        localStorage.setItem('kfa_modules', JSON.stringify(newMods));
        localStorage.setItem('kfa_chapters', JSON.stringify(newChaps));
        localStorage.setItem('kfa_lessons', JSON.stringify(newLess));
    };

    // Log Out
    const handleLogout = async () => {
        await supabaseAuth.auth.signOut();
        router.push('/');
    };

    // Filter helpers
    const getChapterLessons = (chapterId: string) => {
        return lessons
            .filter(l => l.chapter_id === chapterId)
            .sort((a, b) => a.lesson_number - b.lesson_number);
    };

    const getModuleChapters = (moduleId: string) => {
        return chapters
            .filter(c => c.module_id === moduleId)
            .sort((a, b) => a.chapter_number - b.chapter_number);
    };

    const getMaterialIcon = (type: string, hasUrl: boolean = true) => {
        if (!hasUrl) {
            return <FileText className="size-5 text-slate-400 shrink-0" />;
        }
        switch (type?.toLowerCase()) {
            case 'pdf': 
                return <FileText className="size-5 text-red-500 shrink-0" />;
            case 'video': 
                return <Video className="size-5 text-amber-500 shrink-0" />;
            case 'audio': 
                return <Music className="size-5 text-blue-500 shrink-0" />;
            case 'image': 
                return <ImageIcon className="size-5 text-emerald-500 shrink-0" />;
            default: 
                return <FileText className="size-5 text-slate-500 shrink-0" />;
        }
    };

    // Handle Module Switch from Levels Cards
    const handleSelectModule = (moduleId: string) => {
        setSelectedModuleId(moduleId);
        const moduleChaps = getModuleChapters(moduleId);
        
        // Professional default: open only the first chapter so admin gets a neat overview instead of an endless wall
        const newExpanded: Record<string, boolean> = {};
        if (moduleChaps.length > 0) {
            newExpanded[moduleChaps[0].id] = true;
        }
        setExpandedChapters(newExpanded);
        setLevelSearchQuery('');
        setCurrentView('dashboard');
    };

    // Toggle Chapter Accordion
    const toggleChapterExpand = (chapterId: string) => {
        setExpandedChapters(prev => {
            const nextState = !prev[chapterId];
            if (accordionMode) {
                return nextState ? { [chapterId]: true } : {};
            }
            return {
                ...prev,
                [chapterId]: nextState
            };
        });
    };

    // Bulk Expand / Collapse
    const expandAllChapters = () => {
        const moduleChaps = getModuleChapters(selectedModuleId);
        const newExpanded: Record<string, boolean> = {};
        moduleChaps.forEach(c => {
            newExpanded[c.id] = true;
        });
        setExpandedChapters(newExpanded);
    };

    const collapseAllChapters = () => {
        setExpandedChapters({});
    };

    // Quick jump to a specific chapter with highlight flash & smooth scroll
    const jumpToChapter = (chapterId: string) => {
        setExpandedChapters(prev => {
            if (accordionMode) {
                return { [chapterId]: true };
            }
            return { ...prev, [chapterId]: true };
        });
        setHighlightedChapterId(chapterId);
        setTimeout(() => {
            const element = document.getElementById(`chapter-card-${chapterId}`);
            if (element) {
                element.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
        }, 50);
        setTimeout(() => setHighlightedChapterId(null), 2500);
    };

    const reorderChapter = async (sourceId: string, targetId: string) => {
        if (sourceId === targetId || isSavingSequence) return;
        const source = chapters.find(chapter => chapter.id === sourceId);
        const target = chapters.find(chapter => chapter.id === targetId);
        if (!source || !target || source.module_id !== target.module_id) return;

        const previousChapters = chapters;
        const ordered = getModuleChapters(source.module_id);
        const sourceIndex = ordered.findIndex(chapter => chapter.id === sourceId);
        const targetIndex = ordered.findIndex(chapter => chapter.id === targetId);
        const [moved] = ordered.splice(sourceIndex, 1);
        ordered.splice(targetIndex, 0, moved);
        const sequenced = ordered.map((chapter, index) => ({ ...chapter, title: cleanChapterTitle(chapter.title), chapter_number: index + 1 }));
        const sequenceById = new Map(sequenced.map(chapter => [chapter.id, chapter]));
        const optimisticChapters = chapters.map(chapter => sequenceById.get(chapter.id) || chapter);

        setChapters(optimisticChapters);
        setIsSavingSequence(true);
        try {
            if (isUsingFallback) {
                persistLocalData(modules, optimisticChapters, lessons);
                return;
            }
            for (let index = 0; index < sequenced.length; index++) {
                const { error } = await supabaseAuth.from('course_chapters').update({ chapter_number: -100000 - index }).eq('id', sequenced[index].id);
                if (error) throw error;
            }
            for (const chapter of sequenced) {
                const { error } = await supabaseAuth.from('course_chapters').update({ chapter_number: chapter.chapter_number, title: chapter.title }).eq('id', chapter.id);
                if (error) throw error;
            }
        } catch (err) {
            setChapters(previousChapters);
            console.error('Error sequencing chapters:', err);
            alert('The chapter order could not be saved. The previous order has been restored.');
        } finally {
            setIsSavingSequence(false);
        }
    };

    const moveLessonToChapter = async (lessonId: string, targetChapterId: string) => {
        const targetLesson = lessons.find(l => l.id === lessonId);
        if (!targetLesson) return;
        const sourceChapterId = targetLesson.chapter_id;
        if (sourceChapterId === targetChapterId) return;

        setLoading(true);

        // 1. Gather all lessons in target chapter (excluding the dragged one if it's there)
        const targetChapterLessons = lessons
            .filter(l => l.chapter_id === targetChapterId && l.id !== lessonId)
            .sort((a, b) => a.lesson_number - b.lesson_number);
            
        // Append the moved lesson to the end
        const movedLesson = { ...targetLesson, chapter_id: targetChapterId };
        const newTargetList = [...targetChapterLessons, movedLesson].map((l, idx) => ({
            ...l,
            lesson_number: idx + 1
        }));

        // 2. Gather remaining lessons in source chapter
        const sourceChapterLessonsRemaining = lessons
            .filter(l => l.chapter_id === sourceChapterId && l.id !== lessonId)
            .sort((a, b) => a.lesson_number - b.lesson_number)
            .map((l, idx) => ({
                ...l,
                lesson_number: idx + 1
            }));

        if (isUsingFallback) {
            const otherChaptersLessons = lessons.filter(l => l.chapter_id !== sourceChapterId && l.id !== lessonId && l.chapter_id !== targetChapterId);
            const updatedLessonsList = [
                ...otherChaptersLessons,
                ...sourceChapterLessonsRemaining,
                ...newTargetList
            ];
            persistLocalData(modules, chapters, updatedLessonsList);
            setLoading(false);
        } else {
            try {
                // Update target lesson first with temporary safe index to prevent database conflicts
                const { error: moveErr } = await supabaseAuth
                    .from('course_lessons')
                    .update({ 
                        chapter_id: targetChapterId,
                        lesson_number: 99999
                    })
                    .eq('id', lessonId);
                if (moveErr) throw moveErr;

                // Re-sequence source chapter remaining lessons:
                for (const l of sourceChapterLessonsRemaining) {
                    const { error } = await supabaseAuth
                        .from('course_lessons')
                        .update({ lesson_number: l.lesson_number })
                        .eq('id', l.id);
                    if (error) throw error;
                }

                // Re-sequence target chapter lessons:
                for (const l of newTargetList) {
                    const { error } = await supabaseAuth
                        .from('course_lessons')
                        .update({ lesson_number: l.lesson_number })
                        .eq('id', l.id);
                    if (error) throw error;
                }

                await loadDatabaseData();
            } catch (err) {
                console.error('Error moving lesson:', err);
                alert('Failed to move topic material. Please try again.');
            } finally {
                setLoading(false);
            }
        }
    };

    // Open Chapter Edit Modal (populates correctly on edit click)
    const openChapterModal = (chapter?: CourseChapter, e?: React.MouseEvent, targetModuleId?: string) => {
        if (e) e.stopPropagation();
        const resolvedModuleId = targetModuleId || selectedModuleId;
        if (targetModuleId) {
            setSelectedModuleId(targetModuleId);
        }
        
        if (chapter) {
            setEditingItem(chapter);
            setChapterForm({
                title: cleanChapterTitle(chapter.title),
                description: chapter.description || '',
                chapter_number: chapter.chapter_number,
                module_id: chapter.module_id
            });
        } else {
            setEditingItem(null);
            const moduleChapters = getModuleChapters(resolvedModuleId);
            const nextChapterNumber = moduleChapters.reduce(
                (highest, chapter) => Math.max(highest, Number(chapter.chapter_number) || 0),
                0
            ) + 1;
            setChapterForm({
                title: '',
                description: '',
                chapter_number: nextChapterNumber,
                module_id: resolvedModuleId
            });
        }
        setActiveModal('chapter');
    };

    // Save Chapter updates/creates to database or fallback
    const saveChapter = async (e: React.FormEvent) => {
        e.preventDefault();
        const cleanedTitle = cleanChapterTitle(chapterForm.title);
        if (!cleanedTitle || !chapterForm.module_id) return;

        setLoading(true);

        // 1. Prepare the updated chapters list locally
        let updatedChaps = [...chapters];
        const targetChapterId = editingItem ? editingItem.id : crypto.randomUUID();

        // Remove the chapter if it already exists (we'll re-insert it in order)
        updatedChaps = updatedChaps.filter(c => c.id !== targetChapterId);

        // Create the chapter object
        const chapObj: CourseChapter = {
            id: targetChapterId,
            title: cleanedTitle,
            description: chapterForm.description,
            chapter_number: chapterForm.chapter_number,
            module_id: chapterForm.module_id
        };

        // Find sibling chapters in the target module
        const targetModuleChaps = updatedChaps.filter(c => c.module_id === chapterForm.module_id);
        targetModuleChaps.sort((a, b) => a.chapter_number - b.chapter_number);

        // Insert at target index (chapter_number - 1)
        const targetIndex = Math.max(0, Math.min(targetModuleChaps.length, chapterForm.chapter_number - 1));
        targetModuleChaps.splice(targetIndex, 0, chapObj);

        // Re-sequence the target module
        const sequencedTarget = targetModuleChaps.map((c, idx) => ({ ...c, chapter_number: idx + 1 }));

        // Compile the full set of chapters: start with non-target modules
        let finalChapters = updatedChaps.filter(c => c.module_id !== chapterForm.module_id);
        
        // Add the re-sequenced target module chapters
        finalChapters.push(...sequencedTarget);

        // If we moved the chapter from a different module, we also need to re-sequence the source module!
        const isModuleChanged = editingItem && editingItem.module_id !== chapterForm.module_id;
        if (isModuleChanged) {
            const sourceModuleChaps = finalChapters.filter(c => c.module_id === editingItem.module_id);
            sourceModuleChaps.sort((a, b) => a.chapter_number - b.chapter_number);
            const sequencedSource = sourceModuleChaps.map((c, idx) => ({ ...c, chapter_number: idx + 1 }));
            
            // Filter out source module chapters and add the re-sequenced ones
            finalChapters = finalChapters.filter(c => c.module_id !== editingItem.module_id);
            finalChapters.push(...sequencedSource);
        }

        if (isUsingFallback) {
            persistLocalData(modules, finalChapters, lessons);
            setLoading(false);
            setActiveModal(null);
            if (!editingItem) {
                setExpandedChapters(prev => ({ ...prev, [targetChapterId]: true }));
            }
        } else {
            try {
                // Collect all chapters that need database updates/inserts
                // Specifically: those in the target module, and those in the source module (if changed)
                const chaptersToUpdate = finalChapters.filter(c => 
                    c.module_id === chapterForm.module_id || 
                    (isModuleChanged && c.module_id === editingItem.module_id)
                );

                // Step A: Update/Insert with negative chapter numbers to prevent unique index conflicts
                for (let index = 0; index < chaptersToUpdate.length; index++) {
                    const chap = chaptersToUpdate[index];
                    const existsInDb = chapters.some(c => c.id === chap.id);
                    if (!existsInDb) {
                        const { error } = await supabaseAuth.from('course_chapters').insert({
                            id: chap.id,
                            title: chap.title,
                            description: chap.description,
                            module_id: chap.module_id,
                            chapter_number: -100000 - index
                        });
                        if (error) throw error;
                    } else {
                        const { error } = await supabaseAuth.from('course_chapters').update({
                            title: chap.title,
                            description: chap.description,
                            module_id: chap.module_id,
                            chapter_number: -100000 - index
                        }).eq('id', chap.id);
                        if (error) throw error;
                    }
                }

                // Step B: Set final positive chapter numbers
                for (const chap of chaptersToUpdate) {
                    const { error } = await supabaseAuth.from('course_chapters').update({
                        chapter_number: chap.chapter_number
                    }).eq('id', chap.id);
                    if (error) throw error;
                }

                await loadDatabaseData();
                setActiveModal(null);
                if (!editingItem) {
                    setExpandedChapters(prev => ({ ...prev, [targetChapterId]: true }));
                }
            } catch (err) {
                console.error('Chapter save failed:', err);
                const message = err instanceof Error ? err.message : 'Unknown database error';
                alert(`Chapter could not be saved: ${message}`);
            } finally {
                setLoading(false);
            }
        }
    };

    // Delete Chapter
    const deleteChapter = async (id: string, e: React.MouseEvent) => {
        e.stopPropagation();
        
        const deletedChapter = chapters.find(chapter => chapter.id === id);
        if (!deletedChapter) return;

        const chapterLessons = lessons.filter(l => l.chapter_id === id);

        if (!confirm(`Are you sure you want to delete chapter "${deletedChapter.title}"? ${chapterLessons.length > 0 ? `All its ${chapterLessons.length} topics will also be moved to the Recycle Bin.` : ''}`)) {
            return;
        }

        setLoading(true);

        // Move chapter and its lessons to the trash list
        const updatedTrashChaps = [deletedChapter, ...trashChapters];
        setTrashChapters(updatedTrashChaps);
        localStorage.setItem('kfa_trash_chapters', JSON.stringify(updatedTrashChaps));

        if (chapterLessons.length > 0) {
            const updatedTrashLess = [...chapterLessons, ...trashLessons];
            setTrashLessons(updatedTrashLess);
            localStorage.setItem('kfa_trash_lessons', JSON.stringify(updatedTrashLess));
        }

        // Trigger undo toast
        setUndoChapterId(id);
        setTimeout(() => {
            setUndoChapterId(prev => prev === id ? null : prev);
        }, 6000);

        const remainingModuleChapters = getModuleChapters(deletedChapter.module_id)
            .filter(chapter => chapter.id !== id)
            .map((chapter, index) => ({ ...chapter, chapter_number: index + 1 }));

        if (isUsingFallback) {
            const sequenceById = new Map(remainingModuleChapters.map(chapter => [chapter.id, chapter]));
            const updatedChaps = chapters.filter(c => c.id !== id).map(chapter => sequenceById.get(chapter.id) || chapter);
            const updatedLessons = lessons.filter(l => l.chapter_id !== id);
            persistLocalData(modules, updatedChaps, updatedLessons);
            setLoading(false);
        } else {
            try {
                const { error: deleteError } = await supabaseAuth.from('course_chapters').delete().eq('id', id);
                if (deleteError) throw deleteError;
                for (let index = 0; index < remainingModuleChapters.length; index++) {
                    const { error } = await supabaseAuth.from('course_chapters').update({ chapter_number: -100000 - index }).eq('id', remainingModuleChapters[index].id);
                    if (error) throw error;
                }
                for (const chapter of remainingModuleChapters) {
                    const { error } = await supabaseAuth.from('course_chapters').update({ chapter_number: chapter.chapter_number }).eq('id', chapter.id);
                    if (error) throw error;
                }
                await loadDatabaseData();
            } catch (err) {
                console.error('Chapter delete or resequence failed:', err);
                alert('Chapter could not be deleted or renumbered.');
            } finally {
                setLoading(false);
            }
        }
    };

    const parseModuleCategory = (mod: CourseModule) => {
        if (mod.category_id) {
            const matchedCat = categories.find(c => c.id === mod.category_id);
            if (matchedCat) {
                let cleanDesc = mod.description || '';
                const match = cleanDesc.match(/^\[(.*?)\]\s*([\s\S]*)$/);
                if (match) {
                    cleanDesc = match[2].trim();
                }
                return {
                    category: matchedCat.name,
                    description: cleanDesc
                };
            }
        }

        if (!mod.description) {
            return {
                category: mod.module_number < 100 ? 'Proficiency Levels' : 'Specialized Modules',
                description: ''
            };
        }
        const match = mod.description.match(/^\[(.*?)\]\s*([\s\S]*)$/);
        if (match) {
            return {
                category: match[1].trim(),
                description: match[2].trim()
            };
        }
        return {
            category: mod.module_number < 100 ? 'Proficiency Levels' : 'Specialized Modules',
            description: mod.description
        };
    };

    // Open Module Modal
    const openModuleModal = (module?: CourseModule, initialCategory?: string, e?: React.MouseEvent) => {
        if (e) e.stopPropagation();
        if (module) {
            setEditingItem(module);
            const parsed = parseModuleCategory(module);
            setModuleForm({
                title: module.title,
                category: parsed.category,
                description: parsed.description,
                module_number: module.module_number
            });
        } else {
            setEditingItem(null);
            setModuleForm({
                title: '',
                category: initialCategory || 'Specialized Modules',
                description: '',
                module_number: modules.length > 0 ? Math.max(...modules.map(m => m.module_number)) + 1 : 1
            });
        }
        setActiveModal('module');
    };

    // Save Module details
    const saveModule = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!moduleForm.title || !moduleForm.category) return;

        setLoading(true);
        const prefixedDescription = `[${moduleForm.category.trim()}] ${moduleForm.description.trim()}`;

        if (isUsingFallback) {
            let updatedMods = [...modules];
            if (editingItem) {
                updatedMods = updatedMods.map(m => m.id === editingItem.id ? { 
                    ...m, 
                    title: moduleForm.title, 
                    description: prefixedDescription,
                    module_number: Number(moduleForm.module_number)
                } : m);
            } else {
                // Find or link category ID dynamically
            let matchedCat = categories.find(c => c.name.toLowerCase() === moduleForm.category.trim().toLowerCase());
            let categoryId = matchedCat?.id;

            if (!categoryId) {
                const newCatId = crypto.randomUUID();
                const newCatName = moduleForm.category.trim();
                const newCatOrder = categories.length + 1;
                const updatedCats = [...categories, { id: newCatId, name: newCatName, category_order: newCatOrder }];
                setCategories(updatedCats);
                localStorage.setItem('kfa_categories', JSON.stringify(updatedCats));
                categoryId = newCatId;
            }

            const newMod: CourseModule = {
                    id: crypto.randomUUID(),
                    category_id: categoryId,
                    title: moduleForm.title,
                    description: prefixedDescription,
                    module_number: Number(moduleForm.module_number)
                };
                updatedMods.push(newMod);
            }
            persistLocalData(updatedMods, chapters, lessons);
            setLoading(false);
            setActiveModal(null);
        } else {
            try {
                let matchedCat = categories.find(c => c.name.toLowerCase() === moduleForm.category.trim().toLowerCase());
                let categoryId = matchedCat?.id;

                if (!categoryId) {
                    const newCatId = crypto.randomUUID();
                    const newCatName = moduleForm.category.trim();
                    const newCatOrder = categories.length + 1;
                    try {
                        const { data: inserted, error: insertErr } = await supabaseAuth
                            .from('course_categories')
                            .insert([{ id: newCatId, name: newCatName, category_order: newCatOrder }])
                            .select('id')
                            .single();
                        if (!insertErr && inserted) {
                            categoryId = inserted.id;
                        } else {
                            categoryId = newCatId;
                        }
                    } catch (e) {
                        categoryId = newCatId;
                    }
                }

                if (editingItem) {
                    await supabaseAuth
                        .from('course_modules')
                        .update({
                            title: moduleForm.title,
                            description: prefixedDescription,
                            module_number: Number(moduleForm.module_number),
                            category_id: categoryId
                        })
                        .eq('id', editingItem.id);
                } else {
                    await supabaseAuth
                        .from('course_modules')
                        .insert([{
                            id: crypto.randomUUID(),
                            title: moduleForm.title,
                            description: prefixedDescription,
                            module_number: Number(moduleForm.module_number),
                            category_id: categoryId
                        }]);
                }
                await loadDatabaseData();
                setActiveModal(null);
            } catch (err) {
                console.error(err);
                alert('Database update failed.');
            } finally {
                setLoading(false);
            }
        }
    };

    // Delete Module and all its nested chapters and lessons
    const deleteModule = async (id: string, e: React.MouseEvent) => {
        e.stopPropagation();
        if (!confirm('Are you sure you want to delete this level/module? All its chapters and learning materials will be permanently deleted.')) return;

        setLoading(true);
        if (isUsingFallback) {
            const updatedMods = modules.filter(m => m.id !== id);
            const deletedChaps = chapters.filter(c => c.module_id === id);
            const deletedChapIds = deletedChaps.map(c => c.id);
            const updatedChaps = chapters.filter(c => c.module_id !== id);
            const updatedLessons = lessons.filter(l => !deletedChapIds.includes(l.chapter_id));
            
            persistLocalData(updatedMods, updatedChaps, updatedLessons);
            setLoading(false);
        } else {
            try {
                const { data: dbChaps } = await supabaseAuth.from('course_chapters').select('id').eq('module_id', id);
                const chapIds = dbChaps?.map(c => c.id) || [];
                
                if (chapIds.length > 0) {
                    await supabaseAuth.from('course_lessons').delete().in('chapter_id', chapIds);
                    await supabaseAuth.from('course_chapters').delete().eq('module_id', id);
                }
                await supabaseAuth.from('course_modules').delete().eq('id', id);
                await loadDatabaseData();
            } catch (err) {
                console.error(err);
                alert('Delete failed.');
            } finally {
                setLoading(false);
            }
        }
    };

    // Open Category Rename Modal
    const openCategoryRenameModal = (categoryName: string, e?: React.MouseEvent) => {
        if (e) e.stopPropagation();
        setCategoryForm({
            oldName: categoryName,
            newName: categoryName
        });
        setActiveModal('category');
    };

    // Save Category Rename
    const saveCategoryRename = async (e: React.FormEvent) => {
        e.preventDefault();
        const oldName = categoryForm.oldName.trim();
        const newName = categoryForm.newName.trim();
        if (!newName || oldName === newName) {
            setActiveModal(null);
            return;
        }

        setLoading(true);
        const affectedModules = modules.filter(m => {
            const parsed = parseModuleCategory(m);
            return parsed.category === oldName;
        });

        if (isUsingFallback) {
            const updatedCats = categories.map(c => c.name === oldName ? { ...c, name: newName } : c);
            setCategories(updatedCats);
            localStorage.setItem('kfa_categories', JSON.stringify(updatedCats));

            const updatedMods = modules.map(m => {
                const parsed = parseModuleCategory(m);
                if (parsed.category === oldName) {
                    return {
                        ...m,
                        description: `[${newName}] ${parsed.description}`
                    };
                }
                return m;
            });
            persistLocalData(updatedMods, chapters, lessons);
            setLoading(false);
            setActiveModal(null);
        } else {
            try {
                const matchedCat = categories.find(c => c.name.toLowerCase() === oldName.toLowerCase());
                if (matchedCat) {
                    await supabaseAuth
                        .from('course_categories')
                        .update({ name: newName })
                        .eq('id', matchedCat.id);
                }

                for (const mod of affectedModules) {
                    const parsed = parseModuleCategory(mod);
                    await supabaseAuth
                        .from('course_modules')
                        .update({
                            description: `[${newName}] ${parsed.description}`
                        })
                        .eq('id', mod.id);
                }
                await loadDatabaseData();
                setActiveModal(null);
            } catch (err) {
                console.error(err);
                alert('Category rename failed.');
            } finally {
                setLoading(false);
            }
        }
    };

    // Open Lesson Card Edit Modal (populates correctly on card edit click)
    const openLessonModal = (chapterId: string, lesson?: CourseLesson, e?: React.MouseEvent, startWithAudioRecorder?: boolean) => {
        if (e) e.stopPropagation();
        setShowAudioRecorder(!!startWithAudioRecorder);

        if (lesson) {
            setEditingItem(lesson);

            // Backward compatibility: detect legacy audio topics where voice guide was saved into material_url
            const isLegacyAudio = !lesson.audio_url && (
                lesson.material_type === 'audio' ||
                /(voice[-_]?note|audio[-_]|audio[-_]?guide|\.webm|\.mp3|\.wav|\.m4a|\.ogg)/i.test(lesson.material_url || '') ||
                /(voice[-_]?note|audio[-_]|audio[-_]?guide|\.webm|\.mp3|\.wav|\.m4a|\.ogg)/i.test(lesson.file_name || '')
            );

            if (isLegacyAudio) {
                // Populate audio_url as the voice guide and leave material_url clean for primary learning file
                setLessonForm({
                    title: lesson.title,
                    description: lesson.description || '',
                    lesson_number: lesson.lesson_number,
                    material_type: 'file',
                    material_url: '',
                    audio_url: lesson.material_url || '',
                    file_name: '',
                    file_size: '',
                    duration: '',
                    link_url: lesson.link_url || '',
                    chapter_id: lesson.chapter_id,
                    bullet_points_text: (lesson.bullet_points || []).join('\n')
                });
            } else {
                setLessonForm({
                    title: lesson.title,
                    description: lesson.description || '',
                    lesson_number: lesson.lesson_number,
                    material_type: lesson.material_type || 'file',
                    material_url: lesson.material_url || '',
                    audio_url: lesson.audio_url || '',
                    file_name: lesson.file_name || '',
                    file_size: lesson.file_size || '',
                    duration: lesson.duration || '',
                    link_url: lesson.link_url || '',
                    chapter_id: lesson.chapter_id,
                    bullet_points_text: (lesson.bullet_points || []).join('\n')
                });
            }
        } else {
            setEditingItem(null);
            const numLessons = getChapterLessons(chapterId).length;
            setLessonForm({
                title: '',
                description: '',
                lesson_number: numLessons + 1,
                material_type: 'file',
                material_url: '',
                audio_url: '',
                file_name: '',
                file_size: '',
                duration: '',
                link_url: '',
                chapter_id: chapterId,
                bullet_points_text: ''
            });
        }
        setActiveModal('lesson');
    };

    // Primary Attachment File Upload (PDF, Image, Video, Sheet Music)
    const uploadFile = async (file: File) => {
        // Audio selection rule: Audio selection and microphone recording both target the voice guide only
        const isAudioFile = file.type.startsWith('audio/') || 
            /\.(mp3|wav|m4a|ogg|aac|flac)$/i.test(file.name) ||
            (/\.webm$/i.test(file.name) && /(voice|audio|mic)/i.test(file.name));

        if (isAudioFile) {
            await uploadAudioFile(file);
            return;
        }

        const seq = ++uploadSeqRef.current;
        let friendlySize = '';
        if (file.size >= 1024 * 1024) {
            friendlySize = `${(file.size / (1024 * 1024)).toFixed(1)}MB`;
        } else if (file.size >= 1024) {
            friendlySize = `${(file.size / 1024).toFixed(1)}KB`;
        } else {
            friendlySize = `${file.size} Bytes`;
        }

        // MIME Mapping rule
        let mappedType = 'file';
        if (file.type.startsWith('video/') || /\.(mp4|webm|ogv|mov|m4v|mkv)$/i.test(file.name)) {
            mappedType = 'video';
        } else if (file.type.includes('pdf') || file.name.toLowerCase().endsWith('.pdf')) {
            mappedType = 'pdf';
        } else if (file.type.startsWith('image/') || /\.(png|jpe?g|gif|svg|webp|bmp|ico)$/i.test(file.name)) {
            mappedType = 'image';
        }

        setUploadProgress(20);

        if (isUsingFallback) {
            // Simulated upload for local fallbacks
            const interval = setInterval(() => {
                setUploadProgress(prev => {
                    if (prev === null) return null;
                    if (prev >= 100) {
                        clearInterval(interval);
                        setTimeout(() => {
                            if (seq !== uploadSeqRef.current) return;
                            setUploadProgress(null);
                            const objectUrl = URL.createObjectURL(file);
                            setLessonForm(prevForm => ({
                                ...prevForm,
                                material_type: mappedType,
                                material_url: objectUrl,
                                file_name: file.name,
                                file_size: friendlySize,
                                duration: mappedType.toUpperCase() + ' • ' + friendlySize
                            }));
                        }, 400);
                        return 100;
                    }
                    return prev + 25;
                });
            }, 100);
        } else {
            // Live Upload to Supabase bucket 'inventory_materials'
            try {
                const fileExt = file.name.split('.').pop() || 'bin';
                const randomName = `${Math.random().toString(36).substring(2, 12)}_${Date.now()}.${fileExt}`;
                const filePath = `materials/${randomName}`;

                setUploadProgress(50);
                
                const { error: uploadError } = await supabaseAuth.storage
                    .from('inventory_materials')
                    .upload(filePath, file);

                if (uploadError) {
                    throw uploadError;
                }

                if (seq !== uploadSeqRef.current) return;
                setUploadProgress(85);

                const { data: { publicUrl } } = supabaseAuth.storage
                    .from('inventory_materials')
                    .getPublicUrl(filePath);

                if (seq !== uploadSeqRef.current) return;
                setUploadProgress(100);
                setTimeout(() => {
                    if (seq !== uploadSeqRef.current) return;
                    setUploadProgress(null);
                    setLessonForm(prev => ({
                        ...prev,
                        material_type: mappedType,
                        material_url: publicUrl,
                        file_name: file.name,
                        file_size: friendlySize,
                        duration: mappedType.toUpperCase() + ' • ' + friendlySize
                    }));
                }, 300);
            } catch (err: any) {
                console.error('File upload error:', err);
                if (seq === uploadSeqRef.current) {
                    setUploadProgress(null);
                    alert(`Failed to upload learning material: ${err.message || 'Storage upload error'}. Existing content was retained.`);
                }
            }
        }
    };

    // Primary Attachment File Selection Handler
    const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        await uploadFile(file);
        if (e.target) e.target.value = '';
    };

    // Dedicated Recorded / Uploaded Audio Voice Guide
    const uploadAudioFile = async (file: File) => {
        const seq = ++audioUploadSeqRef.current;
        setAudioUploadProgress(20);

        if (isUsingFallback) {
            const interval = setInterval(() => {
                setAudioUploadProgress(prev => {
                    if (prev === null) return null;
                    if (prev >= 100) {
                        clearInterval(interval);
                        setTimeout(() => {
                            if (seq !== audioUploadSeqRef.current) return;
                            setAudioUploadProgress(null);
                            const objectUrl = URL.createObjectURL(file);
                            setLessonForm(prevForm => ({
                                ...prevForm,
                                audio_url: objectUrl
                            }));
                        }, 400);
                        return 100;
                    }
                    return prev + 25;
                });
            }, 100);
        } else {
            try {
                const fileExt = file.name.split('.').pop() || (file.type.includes('ogg') ? 'ogg' : file.type.includes('mp4') ? 'm4a' : 'webm');
                const randomName = `audio_${Math.random().toString(36).substring(2, 12)}_${Date.now()}.${fileExt}`;
                const filePath = `materials/${randomName}`;

                setAudioUploadProgress(50);
                
                const { error: uploadError } = await supabaseAuth.storage
                    .from('inventory_materials')
                    .upload(filePath, file);

                if (uploadError) {
                    throw uploadError;
                }

                if (seq !== audioUploadSeqRef.current) return;
                setAudioUploadProgress(85);

                const { data: { publicUrl } } = supabaseAuth.storage
                    .from('inventory_materials')
                    .getPublicUrl(filePath);

                if (seq !== audioUploadSeqRef.current) return;
                setAudioUploadProgress(100);
                setTimeout(() => {
                    if (seq !== audioUploadSeqRef.current) return;
                    setAudioUploadProgress(null);
                    setLessonForm(prev => ({
                        ...prev,
                        audio_url: publicUrl
                    }));
                }, 300);
            } catch (err: any) {
                console.error('Audio upload error:', err);
                if (seq === audioUploadSeqRef.current) {
                    setAudioUploadProgress(null);
                    alert(`Failed to upload voice guide: ${err.message || 'Storage upload error'}. Existing audio was retained.`);
                }
            }
        }
    };

    // Voice Guide Audio File Selection Handler
    const handleAudioFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        await uploadAudioFile(file);
        if (e.target) e.target.value = '';
    };

    // Save Lesson card details
    const saveLesson = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!lessonForm.title || !lessonForm.chapter_id) return;

        setLoading(true);
        const parsedBulletPoints = lessonForm.bullet_points_text
            ? lessonForm.bullet_points_text.split('\n').map(l => l.trim()).filter(Boolean)
            : [];

        // Fetch lessons belonging to the same chapter and sort by current lesson_number
        const chapterLessons = lessons
            .filter(l => l.chapter_id === lessonForm.chapter_id)
            .sort((a, b) => a.lesson_number - b.lesson_number);

        // Filter out the one we are editing
        const otherLessons = chapterLessons.filter(l => l.id !== (editingItem?.id || ''));

        // Insert at target index
        const targetIdx = Math.max(0, lessonForm.lesson_number - 1);
        const reordered = [...otherLessons];

        const editedPayload = {
            title: lessonForm.title,
            description: lessonForm.description || '',
            material_type: lessonForm.material_type || 'file',
            material_url: lessonForm.material_url || null,
            audio_url: lessonForm.audio_url || null,
            file_name: lessonForm.file_name || null,
            file_size: lessonForm.file_size || null,
            duration: lessonForm.duration || null,
            link_url: lessonForm.link_url || null,
            chapter_id: lessonForm.chapter_id,
            bullet_points: parsedBulletPoints
        };

        if (isUsingFallback) {
            // Reorder in local array
            const localPayload = {
                id: editingItem?.id || 'temp_id',
                ...editedPayload
            };
            reordered.splice(targetIdx, 0, localPayload as any);

            const finalLessons = reordered.map((l, index) => ({
                ...l,
                lesson_number: index + 1
            }));

            let updatedLess = lessons.filter(l => l.chapter_id !== lessonForm.chapter_id);
            const newLessonsForChapter = finalLessons.map(l => {
                if (l.id === 'temp_id') {
                    return {
                        ...l,
                        id: 'less_' + Math.random().toString(36).substring(7)
                    } as CourseLesson;
                }
                return l as CourseLesson;
            });
            updatedLess = [...updatedLess, ...newLessonsForChapter];
            persistLocalData(modules, chapters, updatedLess);
            setLoading(false);
            setShowAudioRecorder(false);
            setActiveModal(null);
        } else {
            try {
                // 1. Temporarily shift all existing lessons in this chapter by +10000 in Supabase to prevent unique index constraint violation
                const existingLessonsInDb = lessons.filter(l => l.chapter_id === lessonForm.chapter_id);
                for (const l of existingLessonsInDb) {
                    await supabaseAuth
                        .from('course_lessons')
                        .update({ lesson_number: l.lesson_number + 10000 })
                        .eq('id', l.id);
                }

                // 2. Build target sequence
                const dbPayload = {
                    id: editingItem?.id || crypto.randomUUID(),
                    ...editedPayload
                };
                reordered.splice(targetIdx, 0, dbPayload as any);

                // 3. Update or Insert each in order
                for (let i = 0; i < reordered.length; i++) {
                    const item = reordered[i];
                    const isNew = item.id === dbPayload.id && !editingItem;
                    if (isNew) {
                        await supabaseAuth
                            .from('course_lessons')
                            .insert([{
                                id: item.id,
                                title: item.title,
                                description: item.description,
                                lesson_number: i + 1,
                                material_type: item.material_type,
                                material_url: item.material_url,
                                audio_url: item.audio_url || null,
                                file_name: item.file_name,
                                file_size: item.file_size,
                                duration: item.duration,
                                link_url: item.link_url,
                                chapter_id: item.chapter_id,
                                bullet_points: item.bullet_points
                            }]);
                    } else {
                        await supabaseAuth
                            .from('course_lessons')
                            .update({
                                title: item.title,
                                description: item.description,
                                lesson_number: i + 1,
                                material_type: item.material_type,
                                material_url: item.material_url,
                                audio_url: item.audio_url || null,
                                file_name: item.file_name,
                                file_size: item.file_size,
                                duration: item.duration,
                                link_url: item.link_url,
                                chapter_id: item.chapter_id,
                                bullet_points: item.bullet_points
                            })
                            .eq('id', item.id);
                    }
                }

                await loadDatabaseData();
                setShowAudioRecorder(false);
                setActiveModal(null);
            } catch (err) {
                console.error(err);
                alert('Database update failed: unique constraint or network error.');
            } finally {
                setLoading(false);
            }
        }
    };

    // Delete Lesson
    const deleteLesson = async (id: string, e: React.MouseEvent) => {
        e.stopPropagation();
        
        // Find the lesson to be deleted
        const lessonToDelete = lessons.find(l => l.id === id);
        if (!lessonToDelete) return;
        
        if (!confirm(`Are you sure you want to delete "${lessonToDelete.title}"? (It will be moved to the Recycle Bin)`)) {
            return;
        }

        setLoading(true);
        
        // Add to trash list
        const updatedTrash = [lessonToDelete, ...trashLessons];
        setTrashLessons(updatedTrash);
        localStorage.setItem('kfa_trash_lessons', JSON.stringify(updatedTrash));
        
        // Trigger undo toast
        setUndoLessonId(id);
        setTimeout(() => {
            setUndoLessonId(prev => prev === id ? null : prev);
        }, 6000);

        if (isUsingFallback) {
            const updatedLess = lessons.filter(l => l.id !== id);
            persistLocalData(modules, chapters, updatedLess);
            setLoading(false);
        } else {
            try {
                const { error } = await supabaseAuth.from('course_lessons').delete().eq('id', id);
                if (error) throw error;
                await loadDatabaseData();
            } catch (err) {
                console.error(err);
                alert('Delete failed.');
            } finally {
                setLoading(false);
            }
        }
    };

    // Restore Lesson from Recycle Bin
    const restoreLesson = async (lessonId: string) => {
        const lessonToRestore = trashLessons.find(l => l.id === lessonId);
        if (!lessonToRestore) return;

        setLoading(true);

        // Remove from trash state and storage
        const updatedTrash = trashLessons.filter(l => l.id !== lessonId);
        setTrashLessons(updatedTrash);
        localStorage.setItem('kfa_trash_lessons', JSON.stringify(updatedTrash));

        // Re-insert into lessons list
        if (isUsingFallback) {
            const updatedLess = [...lessons, lessonToRestore];
            persistLocalData(modules, chapters, updatedLess);
            setLoading(false);
        } else {
            try {
                // Insert the record back into the database
                const { error } = await supabaseAuth.from('course_lessons').insert({
                    id: lessonToRestore.id,
                    title: lessonToRestore.title,
                    description: lessonToRestore.description,
                    material_type: lessonToRestore.material_type,
                    material_url: lessonToRestore.material_url,
                    audio_url: lessonToRestore.audio_url || null,
                    file_name: lessonToRestore.file_name,
                    file_size: lessonToRestore.file_size,
                    duration: lessonToRestore.duration,
                    link_url: lessonToRestore.link_url,
                    chapter_id: lessonToRestore.chapter_id,
                    lesson_number: lessonToRestore.lesson_number,
                    bullet_points: lessonToRestore.bullet_points
                });
                if (error) throw error;
                await loadDatabaseData();
            } catch (err) {
                console.error('Error restoring lesson:', err);
                alert('Failed to restore topic material.');
            } finally {
                setLoading(false);
            }
        }
        
        // Hide undo notification if it was this lesson
        setUndoLessonId(prev => prev === lessonId ? null : prev);
    };

    // Permanently Delete Lesson from Recycle Bin
    const permanentlyDeleteLesson = (lessonId: string) => {
        const lesson = trashLessons.find(l => l.id === lessonId);
        if (!lesson) return;
        if (!confirm(`Are you sure you want to permanently delete "${lesson.title}"? This cannot be undone.`)) {
            return;
        }

        const updatedTrash = trashLessons.filter(l => l.id !== lessonId);
        setTrashLessons(updatedTrash);
        localStorage.setItem('kfa_trash_lessons', JSON.stringify(updatedTrash));
    };
    // Restore Chapter from Recycle Bin (including all its nested topics)
    const restoreChapter = async (chapterId: string) => {
        const chapterToRestore = trashChapters.find(c => c.id === chapterId);
        if (!chapterToRestore) return;

        setLoading(true);

        // Remove from trashChapters
        const updatedTrashChaps = trashChapters.filter(c => c.id !== chapterId);
        setTrashChapters(updatedTrashChaps);
        localStorage.setItem('kfa_trash_chapters', JSON.stringify(updatedTrashChaps));

        // Find topics belonging to this chapter in trashLessons
        const lessonsToRestore = trashLessons.filter(l => l.chapter_id === chapterId);
        const remainingTrashLessons = trashLessons.filter(l => l.chapter_id !== chapterId);
        setTrashLessons(remainingTrashLessons);
        localStorage.setItem('kfa_trash_lessons', JSON.stringify(remainingTrashLessons));

        if (isUsingFallback) {
            const updatedChaps = [...chapters, chapterToRestore];
            const updatedLess = [...lessons, ...lessonsToRestore];
            persistLocalData(modules, updatedChaps, updatedLess);
            setLoading(false);
        } else {
            try {
                // Re-insert chapter record back into database
                const { error: chapError } = await supabaseAuth.from('course_chapters').insert({
                    id: chapterToRestore.id,
                    title: chapterToRestore.title,
                    description: chapterToRestore.description,
                    module_id: chapterToRestore.module_id,
                    chapter_number: chapterToRestore.chapter_number
                });
                if (chapError) throw chapError;

                // Re-insert all restored lessons back into database
                for (const lesson of lessonsToRestore) {
                    await supabaseAuth.from('course_lessons').insert({
                        id: lesson.id,
                        title: lesson.title,
                        description: lesson.description,
                        material_type: lesson.material_type,
                        material_url: lesson.material_url,
                        audio_url: lesson.audio_url || null,
                        file_name: lesson.file_name,
                        file_size: lesson.file_size,
                        duration: lesson.duration,
                        link_url: lesson.link_url,
                        chapter_id: lesson.chapter_id,
                        lesson_number: lesson.lesson_number,
                        bullet_points: lesson.bullet_points
                    });
                }
                await loadDatabaseData();
            } catch (err) {
                console.error('Error restoring chapter:', err);
                alert('Failed to restore chapter structure.');
            } finally {
                setLoading(false);
            }
        }

        // Hide undo notification if it was this chapter
        setUndoChapterId(prev => prev === chapterId ? null : prev);
    };

    // Permanently Delete Chapter from Recycle Bin
    const permanentlyDeleteChapter = (chapterId: string) => {
        const chapter = trashChapters.find(c => c.id === chapterId);
        if (!chapter) return;
        if (!confirm(`Are you sure you want to permanently delete chapter "${chapter.title}"? This will permanently erase all its nested topics as well.`)) {
            return;
        }

        const updatedTrashChaps = trashChapters.filter(c => c.id !== chapterId);
        setTrashChapters(updatedTrashChaps);
        localStorage.setItem('kfa_trash_chapters', JSON.stringify(updatedTrashChaps));

        // Erase nested lessons from trash too
        const remainingTrashLessons = trashLessons.filter(l => l.chapter_id !== chapterId);
        setTrashLessons(remainingTrashLessons);
        localStorage.setItem('kfa_trash_lessons', JSON.stringify(remainingTrashLessons));
    };

    // Clear all Recycle Bin items (topics and chapters)
    const clearTrash = () => {
        if (trashLessons.length === 0 && trashChapters.length === 0) return;
        if (!confirm('Are you sure you want to empty the Recycle Bin? All items will be permanently deleted.')) {
            return;
        }
        setTrashLessons([]);
        setTrashChapters([]);
        localStorage.removeItem('kfa_trash_lessons');
        localStorage.removeItem('kfa_trash_chapters');
    };

    // Trigger Play/View attachment previewer overlay
    const handlePlayPreview = (lesson: CourseLesson, e: React.MouseEvent) => {
        e.stopPropagation();
        if (!lesson.material_url) {
            alert('No attachment uploaded for this lesson.');
            return;
        }
        setMediaPreview({
            type: lesson.material_type || 'file',
            url: lesson.material_url,
            title: lesson.title
        });
    };

    // Trigger Cloud Backup Synchronization
    const triggerBackupSync = async () => {
        setIsSyncing(true);
        try {
            // Upsert categories, modules, chapters, and lessons from local state to remote database
            if (categories.length > 0) {
                const { error: catErr } = await supabaseAuth
                    .from('course_categories')
                    .upsert(categories, { onConflict: 'id' });
                if (catErr) throw catErr;
            }

            if (modules.length > 0) {
                const { error: modErr } = await supabaseAuth
                    .from('course_modules')
                    .upsert(modules, { onConflict: 'id' });
                if (modErr) throw modErr;
            }

            if (chapters.length > 0) {
                const { error: chapErr } = await supabaseAuth
                    .from('course_chapters')
                    .upsert(chapters, { onConflict: 'id' });
                if (chapErr) throw chapErr;
            }

            if (lessons.length > 0) {
                const { error: lesErr } = await supabaseAuth
                    .from('course_lessons')
                    .upsert(lessons, { onConflict: 'id' });
                if (lesErr) throw lesErr;
            }

            // Fetch the updated counts & stats
            const { count: studentCount } = await supabaseAuth
                .from('users')
                .select('*', { count: 'exact', head: true })
                .or('role.eq.student,role.eq.pending,role.eq.mentor');
            if (studentCount !== null) {
                setActiveStudentsCount(studentCount);
            }

            const { data: progressRecords } = await supabaseAuth
                .from('student_topic_progress')
                .select('lesson_id, status')
                .eq('status', 'completed');
            if (progressRecords) {
                setStudentProgressRecords(progressRecords);
            }

            setLastSyncedText('Synced just now');
            setIsUsingFallback(false);
            alert('Cloud Sync Complete: Remote database and local state have been successfully synchronized!');
        } catch (err) {
            console.error('Failed to sync to database:', err);
            alert(`Sync Failed: ${err instanceof Error ? err.message : 'Unknown database error'}`);
        } finally {
            setIsSyncing(false);
        }
    };

    // Computed Info
    const activeModule = modules.find(m => m.id === selectedModuleId);
    const activeModuleParsed = activeModule ? parseModuleCategory(activeModule) : null;
    const activeHeadline = activeModule ? activeModule.title : '';

    // Dynamic calculations for Active Class Completion
    const activeModuleChapters = chapters.filter(c => c.module_id === selectedModuleId);
    const activeModuleLessons = lessons.filter(l => activeModuleChapters.some(c => c.id === l.chapter_id));
    const activeModuleLessonIds = new Set(activeModuleLessons.map(l => l.id));
    
    const completedCountForActiveModule = studentProgressRecords.filter(p => activeModuleLessonIds.has(p.lesson_id)).length;
    
    // Check if we have live DB stats
    const hasDbStats = !isUsingFallback && activeStudentsCount > 0;
    const finalActiveStudentsCount = hasDbStats ? activeStudentsCount : 14;
    
    // Total possible completions
    const totalPossibleCompletions = finalActiveStudentsCount * activeModuleLessons.length;
    
    // Calculate rate
    const completionRate = hasDbStats && totalPossibleCompletions > 0
        ? Math.round((completedCountForActiveModule / totalPossibleCompletions) * 100)
        : 78; // Fallback simulation if offline or clean DB

    const masteredCount = hasDbStats && finalActiveStudentsCount > 0
        ? Math.round(completedCountForActiveModule / finalActiveStudentsCount)
        : Math.round(activeModuleLessons.length * 0.78); // Fallback simulation (78% of active lessons)

    const estimatedDbSize = `${((lessons.length * 15 + chapters.length * 5 + modules.length * 2) / 100).toFixed(1)}MB`;
    const activeBadgeText = (() => {
        if (!activeModuleParsed || !activeModule) return 'ACTIVE CURRICULUM';
        let catText = activeModuleParsed.category;
        if (catText === 'Proficiency Levels') {
            catText = 'ACTIVE CURRICULUM';
        }
        
        let levelText = '';
        if (activeModule.module_number === 1) levelText = 'BEGINNER';
        else if (activeModule.module_number === 2) levelText = 'ELEMENTARY';
        else if (activeModule.module_number === 3) levelText = 'INTERMEDIATE';
        else if (activeModule.module_number === 4) levelText = 'ADVANCED';
        
        if (levelText) {
            return `${catText.toUpperCase()} • ${levelText}`;
        }
        return catText.toUpperCase();
    })();
    const moduleChapters = getModuleChapters(selectedModuleId);

    // In-Level Search Filter Computations
    const levelSearchLower = levelSearchQuery.trim().toLowerCase();
    const hasLevelSearch = levelSearchLower.length > 0;

    const filteredModuleChapters = useMemo(() => {
        if (!hasLevelSearch) return moduleChapters;
        return moduleChapters.filter(chap => {
            const chapTitleMatch = (chap.title || '').toLowerCase().includes(levelSearchLower);
            const chapDescMatch = (chap.description || '').toLowerCase().includes(levelSearchLower);
            if (chapTitleMatch || chapDescMatch) return true;
            const chapLessons = getChapterLessons(chap.id);
            return chapLessons.some(l => 
                (l.title || '').toLowerCase().includes(levelSearchLower) ||
                (l.description || '').toLowerCase().includes(levelSearchLower) ||
                (l.file_name || '').toLowerCase().includes(levelSearchLower) ||
                (l.bullet_points || []).some(bp => bp.toLowerCase().includes(levelSearchLower))
            );
        });
    }, [moduleChapters, hasLevelSearch, levelSearchLower, lessons]);

    const getFilteredChapterLessons = (chapterId: string, chap: CourseChapter) => {
        const allLessons = getChapterLessons(chapterId);
        if (!hasLevelSearch) return allLessons;
        const chapMatches = (chap.title || '').toLowerCase().includes(levelSearchLower) ||
                            (chap.description || '').toLowerCase().includes(levelSearchLower);
        if (chapMatches) return allLessons;
        return allLessons.filter(l => 
            (l.title || '').toLowerCase().includes(levelSearchLower) ||
            (l.description || '').toLowerCase().includes(levelSearchLower) ||
            (l.file_name || '').toLowerCase().includes(levelSearchLower) ||
            (l.bullet_points || []).some(bp => bp.toLowerCase().includes(levelSearchLower))
        );
    };

    const isChapterExpanded = (chapId: string) => {
        if (hasLevelSearch) {
            // When filtering in level, expand matching chapters by default unless explicitly collapsed
            return expandedChapters[chapId] !== false;
        }
        return !!expandedChapters[chapId];
    };

    const openChaptersCount = useMemo(() => {
        return moduleChapters.filter(c => isChapterExpanded(c.id)).length;
    }, [moduleChapters, expandedChapters, hasLevelSearch]);

    const totalLevelMatchingTopics = useMemo(() => {
        if (!hasLevelSearch) return 0;
        return activeModuleLessons.filter(l => 
            (l.title || '').toLowerCase().includes(levelSearchLower) ||
            (l.description || '').toLowerCase().includes(levelSearchLower) ||
            (l.file_name || '').toLowerCase().includes(levelSearchLower) ||
            (l.bullet_points || []).some(bp => bp.toLowerCase().includes(levelSearchLower))
        ).length;
    }, [hasLevelSearch, activeModuleLessons, levelSearchLower]);

    const searchLower = searchQuery.trim().toLowerCase();
    const hasSearch = searchLower.length > 0;

    const matchedLessons = useMemo(() => {
        if (!hasSearch) return [];
        return lessons.filter(l => 
            (l.title || '').toLowerCase().includes(searchLower) ||
            (l.description || '').toLowerCase().includes(searchLower) ||
            (l.file_name || '').toLowerCase().includes(searchLower)
        );
    }, [lessons, searchLower, hasSearch]);

    const matchedChapters = useMemo(() => {
        if (!hasSearch) return [];
        return chapters.filter(c => 
            (c.title || '').toLowerCase().includes(searchLower) ||
            (c.description || '').toLowerCase().includes(searchLower)
        );
    }, [chapters, searchLower, hasSearch]);

    const matchedModules = useMemo(() => {
        if (!hasSearch) return [];
        return modules.filter(m => 
            (m.title || '').toLowerCase().includes(searchLower) ||
            (m.description || '').toLowerCase().includes(searchLower)
        );
    }, [modules, searchLower, hasSearch]);

    // Filters based on header search query
    const filteredModules = modules.filter(m => {
        if (!searchQuery) return true;
        const q = searchQuery.toLowerCase();
        return m.title.toLowerCase().includes(q) || m.description.toLowerCase().includes(q);
    });

    // Group all modules dynamically by category prefix in the description
    // (Tree search filtering happens across category/module/chapter/topic in visibleInventoryTree)
    const groupedModules: Record<string, CourseModule[]> = {};
    modules.forEach(mod => {
        const parsed = parseModuleCategory(mod);
        const category = parsed.category;
        if (!groupedModules[category]) {
            groupedModules[category] = [];
        }
        groupedModules[category].push(mod);
    });

    // Sort categories: "Proficiency Levels" first, "Specialized Modules" second, then others alphabetically
    const sortedCategories = Object.keys(groupedModules).sort((a, b) => {
        if (a === 'Proficiency Levels') return -1;
        if (b === 'Proficiency Levels') return 1;
        if (a === 'Specialized Modules') return -1;
        if (b === 'Specialized Modules') return 1;
        return a.localeCompare(b);
    });

    const getCategoryTheme = (_category: string) => ({
        dot: 'bg-[#ecb613]',
        bar: 'bg-[#ecb613]',
        cardAccent: 'hover:border-[#ecb613] dark:hover:border-[#ecb613]/60',
        iconBox: 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200/60 dark:border-amber-800/40 text-amber-700 dark:text-[#ecb613]',
        pillActive: 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white',
        badge: 'bg-slate-100 dark:bg-slate-800 border-slate-200/80 dark:border-slate-700 text-slate-600 dark:text-slate-300',
        openText: 'text-amber-700 dark:text-[#ecb613]'
    });

    const getLevelBadge = (levelNum: number, category: string) => {
        if (category !== 'Proficiency Levels') {
            const theme = getCategoryTheme(category);
            return <span className={`px-2 py-0.5 border rounded-full text-[10px] font-extrabold tracking-wide uppercase ${theme.badge}`}>{category}</span>;
        }
        switch (levelNum) {
            case 1: return <span className="px-2 py-0.5 bg-emerald-500/15 border border-emerald-500/30 rounded-full text-[10px] text-emerald-700 dark:text-emerald-300 font-extrabold tracking-wide uppercase">Beginner</span>;
            case 2: return <span className="px-2 py-0.5 bg-amber-500/15 border border-amber-500/30 rounded-full text-[10px] text-amber-800 dark:text-amber-300 font-extrabold tracking-wide uppercase">Elementary</span>;
            case 3: return <span className="px-2 py-0.5 bg-blue-500/15 border border-blue-500/30 rounded-full text-[10px] text-blue-700 dark:text-blue-300 font-extrabold tracking-wide uppercase">Intermediate</span>;
            case 4: return <span className="px-2 py-0.5 bg-purple-500/15 border border-purple-500/30 rounded-full text-[10px] text-purple-700 dark:text-purple-300 font-extrabold tracking-wide uppercase">Advanced</span>;
            default: return <span className="px-2 py-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-full text-[10px] text-slate-600 dark:text-slate-300 font-extrabold tracking-wide uppercase">Level {levelNum}</span>;
        }
    };

    const getLevelIcon = (levelNum: number) => {
        switch (levelNum) {
            case 1: return <Keyboard className="size-4" />;
            case 2: return <Music className="size-4" />;
            case 3: return <Users className="size-4" />;
            case 4: return <Award className="size-4" />;
            default: return <BookOpen className="size-4" />;
        }
    };

    // Unified collapsible tree (Category -> Module -> Chapter -> Topics), filtered live by category + searchQuery
    const trimmedTreeQuery = searchQuery.trim().toLowerCase();
    const hasTreeSearch = trimmedTreeQuery.length > 0;

    const visibleInventoryTree = sortedCategories
        .filter(category => selectedCategoryFilter === 'all' || selectedCategoryFilter === category)
        .map(category => {
            const catMatches = hasTreeSearch && category.toLowerCase().includes(trimmedTreeQuery);
            const catModules = (groupedModules[category] || [])
                .map(mod => {
                    const parsed = parseModuleCategory(mod);
                    const modChaps = getModuleChapters(mod.id);
                    const modMatches = hasTreeSearch && (
                        catMatches ||
                        (mod.title || '').toLowerCase().includes(trimmedTreeQuery) ||
                        stripHtml(parsed.description || '').toLowerCase().includes(trimmedTreeQuery)
                    );

                    const visibleChaps = modChaps
                        .map(chap => {
                            const chapLessons = getChapterLessons(chap.id);
                            const chapMatches = hasTreeSearch && (
                                modMatches ||
                                (chap.title || '').toLowerCase().includes(trimmedTreeQuery) ||
                                stripHtml(chap.description || '').toLowerCase().includes(trimmedTreeQuery) ||
                                `ch ${chap.chapter_number}`.includes(trimmedTreeQuery) ||
                                `ch${chap.chapter_number}`.includes(trimmedTreeQuery)
                            );

                            const visibleLessons = !hasTreeSearch || chapMatches
                                ? chapLessons
                                : chapLessons.filter(l =>
                                    (l.title || '').toLowerCase().includes(trimmedTreeQuery) ||
                                    stripHtml(l.description || '').toLowerCase().includes(trimmedTreeQuery) ||
                                    (l.file_name || '').toLowerCase().includes(trimmedTreeQuery) ||
                                    (l.bullet_points || []).some(bp => bp.toLowerCase().includes(trimmedTreeQuery))
                                );

                            if (hasTreeSearch && !chapMatches && visibleLessons.length === 0) {
                                return null;
                            }

                            return {
                                ...chap,
                                allLessonsCount: chapLessons.length,
                                visibleLessons
                            };
                        })
                        .filter(Boolean) as (CourseChapter & { allLessonsCount: number; visibleLessons: CourseLesson[] })[];

                    if (hasTreeSearch && !modMatches && visibleChaps.length === 0) {
                        return null;
                    }

                    const totalTopicsCount = modChaps.reduce((sum, c) => sum + getChapterLessons(c.id).length, 0);

                    return {
                        ...mod,
                        parsed,
                        allChaptersCount: modChaps.length,
                        totalTopicsCount,
                        visibleChaps
                    };
                })
                .filter(Boolean) as (CourseModule & {
                    parsed: { category: string; description: string };
                    allChaptersCount: number;
                    totalTopicsCount: number;
                    visibleChaps: (CourseChapter & { allLessonsCount: number; visibleLessons: CourseLesson[] })[];
                })[];

            return {
                category,
                modules: catModules
            };
        })
        .filter(group => !hasTreeSearch || group.modules.length > 0);

    const handleExpandAllTree = () => {
        const nextCats: Record<string, boolean> = {};
        const nextMods: Record<string, boolean> = {};
        const nextChaps: Record<string, boolean> = {};
        visibleInventoryTree.forEach(group => {
            nextCats[group.category] = true;
            group.modules.forEach(mod => {
                nextMods[mod.id] = true;
                mod.visibleChaps.forEach(chap => {
                    nextChaps[chap.id] = true;
                });
            });
        });
        setExpandedCategories(nextCats);
        setExpandedModules(nextMods);
        setExpandedChapters(nextChaps);
    };

    const handleCollapseAllTree = () => {
        setExpandedModules({});
        setExpandedChapters({});
    };

    return (
        <div className="flex h-[100dvh] md:h-screen bg-[#f8f8f6] dark:bg-[#14120c] text-slate-900 dark:text-slate-100 font-sans overflow-hidden">
            <TeacherSidebar teacherProfile={teacherProfile} handleLogout={handleLogout} />
            
            <main className="flex-1 flex flex-col min-w-0 overflow-hidden relative">
                <TeacherHeader 
                    title={currentView === 'dashboard' && activeModule ? `${activeModule.title.split(':')[0]} • Inventory` : "Inventory Library"}
                    avatarUrl={teacherProfile?.profile_pic_url}
                    userName={teacherProfile?.name}
                    searchQuery={searchQuery}
                    onSearchChange={setSearchQuery}
                    placeholder="Search modules, chapters, topics or files..."
                    backLink={teacherProfile?.role === 'admin' ? '/admin-dashboard' : '/teacher-dashboard'}
                >
                    {/* Recycle Bin Button */}
                    <button
                        onClick={() => setShowTrashModal(true)}
                        className="size-9 sm:size-10 flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-400 hover:bg-[#ecb613]/10 hover:text-[#ecb613] transition-colors relative shrink-0 cursor-pointer"
                        title="Recycle Bin (Deleted Materials)"
                    >
                        <Trash2 className="size-5" />
                        {(trashLessons.length + trashChapters.length) > 0 && (
                            <span className="absolute -top-1 -right-1 bg-amber-500 text-slate-950 font-black font-mono text-[9px] size-4 rounded-full flex items-center justify-center border-2 border-white dark:border-slate-900 leading-none">
                                {trashLessons.length + trashChapters.length}
                            </span>
                        )}
                    </button>
                </TeacherHeader>

                {/* Subtle offline notice only when in fallback mode */}
                {isUsingFallback && (
                    <div className="px-4 sm:px-8 py-2 bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200/70 dark:border-amber-800/40 flex items-center gap-2 text-xs font-semibold text-amber-800 dark:text-amber-300 shrink-0">
                        <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse shrink-0" />
                        <span>Offline preview mode — showing local fallback data.</span>
                    </div>
                )}

                {loading ? (
                    <div className="flex-1 flex flex-col items-center justify-center">
                        <Loader2 className="w-8 h-8 animate-spin text-[#ecb613] mb-3" />
                        <p className="text-xs font-semibold text-slate-400 uppercase tracking-widest animate-pulse">Loading Inventory Library...</p>
                    </div>
                ) : (
                    <div className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-6 md:p-8 min-w-0">
                        <div className="max-w-[1680px] mx-auto w-full space-y-4 animate-fadeIn text-left">

                            {/* ==================== VIEW S: SEARCH RESULTS ==================== */}
                            {hasSearch && (
                                <div className="space-y-5">
                                    <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/40">
                                        <span className="text-xs font-bold text-amber-900 dark:text-amber-200 truncate">
                                            Results for &ldquo;{searchQuery}&rdquo; — {matchedLessons.length} topics · {matchedChapters.length} chapters · {matchedModules.length} modules
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => setSearchQuery('')}
                                            className="text-xs font-black text-amber-700 dark:text-amber-300 hover:underline shrink-0 cursor-pointer"
                                        >
                                            Clear
                                        </button>
                                    </div>

                                    {matchedLessons.length === 0 && matchedChapters.length === 0 && matchedModules.length === 0 ? (
                                        <div className="p-10 text-center bg-white dark:bg-slate-900 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl text-slate-400">
                                            <HelpCircle className="size-8 text-amber-500 stroke-[1.5] mx-auto mb-2 opacity-60" />
                                            <p className="text-xs font-semibold">No modules, chapters, or topics match your search.</p>
                                        </div>
                                    ) : (
                                        <div className="space-y-5">
                                            {matchedLessons.length > 0 && (
                                                <div className="space-y-2.5">
                                                    <h3 className="text-[11px] font-black uppercase tracking-widest text-slate-400">Topics ({matchedLessons.length})</h3>
                                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                                                        {matchedLessons.map(lesson => {
                                                            const chap = chapters.find(c => c.id === lesson.chapter_id);
                                                            const mod = chap ? modules.find(m => m.id === chap.module_id) : null;
                                                            const hasAttachment = !!lesson.material_url;
                                                            const hasAudio = !!lesson.audio_url;
                                                            const mediaInfo = getCurriculumMediaInfo(lesson);

                                                            return (
                                                                <div
                                                                    key={lesson.id}
                                                                    onClick={() => setSelectedLessonPreview(lesson)}
                                                                    className="rounded-xl p-3.5 border bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-[#ecb613] hover:shadow-md transition-all cursor-pointer flex flex-col justify-between gap-2.5"
                                                                >
                                                                    <div className="space-y-1">
                                                                        <div className="flex items-center justify-between gap-2">
                                                                            <div className="flex items-center gap-1.5 min-w-0">
                                                                                {getMaterialIcon(mediaInfo.mediaType || lesson.material_type, mediaInfo.hasMedia)}
                                                                                <span className="text-[10px] font-black text-amber-600 dark:text-[#ecb613] uppercase font-mono shrink-0">
                                                                                    Topic {lesson.lesson_number}
                                                                                </span>
                                                                                {mod && (
                                                                                    <span className="text-[10px] font-bold text-slate-400 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded truncate">
                                                                                        {mod.title.split(':')[0]}
                                                                                    </span>
                                                                                )}
                                                                            </div>
                                                                            <button
                                                                                type="button"
                                                                                onClick={(e) => {
                                                                                    if (chap) openLessonModal(chap.id, lesson, e);
                                                                                }}
                                                                                className="p-1 rounded-md text-slate-400 hover:text-amber-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                                                                                title="Edit Topic"
                                                                            >
                                                                                <Edit2 className="size-3.5" />
                                                                            </button>
                                                                        </div>
                                                                        <h4 className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white leading-snug line-clamp-1">
                                                                            {lesson.title}
                                                                        </h4>
                                                                        {stripHtml(lesson.description) && (
                                                                            <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">
                                                                                {stripHtml(lesson.description)}
                                                                            </p>
                                                                        )}
                                                                    </div>

                                                                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800" onClick={e => e.stopPropagation()}>
                                                                        <span className="text-[10px] font-semibold text-slate-400 truncate">
                                                                            {mediaInfo.badgeLabel || 'TOPIC'}
                                                                        </span>
                                                                        <div className="flex items-center gap-1.5 shrink-0">
                                                                            {hasAudio && (
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={(e) => {
                                                                                        e.stopPropagation();
                                                                                        setMediaPreview({ type: 'audio', url: lesson.audio_url!, title: `${lesson.title} • Audio Demo` });
                                                                                    }}
                                                                                    className="px-2 py-1 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-extrabold cursor-pointer"
                                                                                >
                                                                                    Audio
                                                                                </button>
                                                                            )}
                                                                            {hasAttachment && (
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={(e) => handlePlayPreview(lesson, e)}
                                                                                    className="px-2 py-1 rounded-md bg-[#ecb613] text-slate-950 text-[10px] font-black cursor-pointer"
                                                                                >
                                                                                    Play
                                                                                </button>
                                                                            )}
                                                                            {chap && mod && (
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() => {
                                                                                        setSearchQuery('');
                                                                                        setSelectedModuleId(mod.id);
                                                                                        setExpandedChapters({ [chap.id]: true });
                                                                                        setCurrentView('dashboard');
                                                                                    }}
                                                                                    className="px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-bold cursor-pointer"
                                                                                >
                                                                                    Chapter →
                                                                                </button>
                                                                            )}
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                            )}

                                            {matchedChapters.length > 0 && (
                                                <div className="space-y-2.5">
                                                    <h3 className="text-[11px] font-black uppercase tracking-widest text-slate-400">Chapters ({matchedChapters.length})</h3>
                                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                                                        {matchedChapters.map(chap => {
                                                            const mod = modules.find(m => m.id === chap.module_id);
                                                            return (
                                                                <div
                                                                    key={chap.id}
                                                                    onClick={() => {
                                                                        if (mod) {
                                                                            setSearchQuery('');
                                                                            setSelectedModuleId(mod.id);
                                                                            setExpandedChapters({ [chap.id]: true });
                                                                            setCurrentView('dashboard');
                                                                        }
                                                                    }}
                                                                    className="rounded-xl p-3.5 border border-slate-200 dark:border-slate-800 hover:border-[#ecb613] hover:shadow-sm transition-all cursor-pointer bg-white dark:bg-slate-900 flex items-center justify-between gap-2"
                                                                >
                                                                    <div className="min-w-0">
                                                                        <div className="text-[10px] font-black text-amber-600 uppercase">Ch {chap.chapter_number} · {mod?.title}</div>
                                                                        <div className="text-xs font-bold text-slate-900 dark:text-white truncate mt-0.5">{chap.title}</div>
                                                                    </div>
                                                                    <span className="text-[11px] font-black text-amber-600 shrink-0">Open →</span>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                            )}

                                            {matchedModules.length > 0 && (
                                                <div className="space-y-2.5">
                                                    <h3 className="text-[11px] font-black uppercase tracking-widest text-slate-400">Modules ({matchedModules.length})</h3>
                                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                                                        {matchedModules.map(mod => (
                                                            <div
                                                                key={mod.id}
                                                                onClick={() => {
                                                                    setSearchQuery('');
                                                                    handleSelectModule(mod.id);
                                                                }}
                                                                className="rounded-xl p-3.5 border border-slate-200 dark:border-slate-800 hover:border-[#ecb613] hover:shadow-sm transition-all cursor-pointer bg-white dark:bg-slate-900 flex items-center justify-between gap-2"
                                                            >
                                                                <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{mod.title}</div>
                                                                <span className="text-[11px] font-black text-amber-600 shrink-0">Open →</span>
                                                            </div>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* ==================== VIEW A: COMPACT CARD VIEW (MODULES LIBRARY) ==================== */}
                            {!hasSearch && currentView === 'landing' && (
                                <div className="space-y-4">
                                    {/* Single Slim Top Toolbar */}
                                    <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                        <div className="flex items-center gap-1.5 overflow-x-auto sm:overflow-visible sm:flex-wrap pb-0.5 sm:pb-0 min-w-0">
                                            <button
                                                type="button"
                                                onClick={() => setSelectedCategoryFilter('all')}
                                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all shrink-0 border cursor-pointer ${
                                                    selectedCategoryFilter === 'all'
                                                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                                                        : 'bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                                                }`}
                                            >
                                                All ({modules.length})
                                            </button>
                                            {sortedCategories.map(cat => {
                                                const isActive = selectedCategoryFilter === cat;
                                                const count = (groupedModules[cat] || []).length;
                                                return (
                                                    <button
                                                        key={cat}
                                                        type="button"
                                                        onClick={() => setSelectedCategoryFilter(cat)}
                                                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all shrink-0 border cursor-pointer ${
                                                            isActive
                                                                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                                                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                                                        }`}
                                                    >
                                                        {cat} ({count})
                                                    </button>
                                                );
                                            })}
                                        </div>

                                        <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                                            <span className="text-[11px] font-bold text-slate-400">
                                                {chapters.length} ch · {lessons.length} topics
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => openModuleModal(undefined, selectedCategoryFilter !== 'all' ? selectedCategoryFilter : sortedCategories[0])}
                                                className="min-h-[32px] inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-[#ecb613] hover:bg-amber-500 text-slate-950 font-black text-[11px] tracking-wide uppercase transition-all cursor-pointer shrink-0"
                                            >
                                                <Plus className="size-3.5 stroke-[3]" />
                                                <span>Module</span>
                                            </button>
                                        </div>
                                    </div>

                                    {/* Category Sections with Prominent Color-Coded Headlines & Compact Module Cards */}
                                    {sortedCategories
                                        .filter(category => selectedCategoryFilter === 'all' || selectedCategoryFilter === category)
                                        .map((category) => {
                                        const theme = getCategoryTheme(category);
                                        const catMods = groupedModules[category] || [];

                                        return (
                                        <div key={category} className="space-y-3">
                                            {/* Clean Soft Neutral Section Headline Strip */}
                                            <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-[#f1efe9] dark:bg-slate-800/75 border border-slate-200/90 dark:border-slate-700/80">
                                                <div className="flex items-center gap-2.5 min-w-0">
                                                    <span className="w-1 h-5 rounded-full bg-[#ecb613] shrink-0" />
                                                    <h2 className="font-bold text-base sm:text-[17px] tracking-wide text-slate-800 dark:text-slate-100 truncate">
                                                        {category}
                                                    </h2>
                                                    <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 text-slate-500 dark:text-slate-400 shrink-0">
                                                        {catMods.length} {catMods.length === 1 ? 'Module' : 'Modules'}
                                                    </span>
                                                    <button
                                                        type="button"
                                                        onClick={(e) => openCategoryRenameModal(category, e)}
                                                        className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-md hover:bg-white/80 dark:hover:bg-slate-700 transition-colors cursor-pointer shrink-0"
                                                        title="Rename Category"
                                                    >
                                                        <Edit2 className="size-3.5" />
                                                    </button>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => openModuleModal(undefined, category)}
                                                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 hover:bg-[#ecb613] text-slate-700 dark:text-slate-200 hover:text-slate-950 border border-slate-200/90 dark:border-slate-700 hover:border-[#ecb613] text-[11px] font-bold tracking-wide transition-all cursor-pointer shrink-0"
                                                >
                                                    <Plus className="size-3.5 stroke-[2.5]" />
                                                    <span>Add Module</span>
                                                </button>
                                            </div>

                                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                                                {catMods.map((mod) => {
                                                    const parsed = parseModuleCategory(mod);
                                                    const chapsInMod = getModuleChapters(mod.id);
                                                    const totalResources = chapsInMod.reduce((sum, c) => sum + getChapterLessons(c.id).length, 0);
                                                    const cleanDesc = stripHtml(parsed.description);

                                                    return (
                                                        <div
                                                            key={mod.id}
                                                            onClick={() => {
                                                                setSelectedModuleId(mod.id);
                                                                const firstChap = chapsInMod[0];
                                                                setExpandedChapters(firstChap ? { [firstChap.id]: true } : {});
                                                                setCurrentView('dashboard');
                                                            }}
                                                            className={`group rounded-xl p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer shadow-2xs hover:shadow-md transition-all duration-150 flex flex-col justify-between gap-2.5 text-left ${theme.cardAccent}`}
                                                        >
                                                            <div className="space-y-2">
                                                                <div className="flex items-center justify-between gap-2">
                                                                    <div className="flex items-center gap-2 min-w-0">
                                                                        <div className={`size-8 rounded-lg border flex items-center justify-center shrink-0 ${theme.iconBox}`}>
                                                                            {getLevelIcon(mod.module_number)}
                                                                        </div>
                                                                        <div className="truncate">
                                                                            {getLevelBadge(mod.module_number, category)}
                                                                        </div>
                                                                    </div>
                                                                    <div
                                                                        className="flex items-center gap-0.5 shrink-0 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity"
                                                                        onClick={(e) => e.stopPropagation()}
                                                                    >
                                                                        <button
                                                                            type="button"
                                                                            onClick={(e) => openModuleModal(mod, category, e)}
                                                                            className="p-1 rounded-md text-slate-400 hover:text-amber-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                                                            title="Edit Module"
                                                                        >
                                                                            <Edit2 className="size-3.5" />
                                                                        </button>
                                                                        <button
                                                                            type="button"
                                                                            onClick={(e) => deleteModule(mod.id, e)}
                                                                            className="p-1 rounded-md text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                                                                            title="Delete Module"
                                                                        >
                                                                            <Trash2 className="size-3.5" />
                                                                        </button>
                                                                    </div>
                                                                </div>

                                                                <div>
                                                                    <h3 className="font-black text-sm text-slate-900 dark:text-white leading-snug transition-colors line-clamp-1">
                                                                        {mod.title}
                                                                    </h3>
                                                                    {cleanDesc && cleanDesc.toLowerCase() !== mod.title.toLowerCase() && (
                                                                        <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium leading-snug line-clamp-1 mt-0.5">
                                                                            {cleanDesc}
                                                                        </p>
                                                                    )}
                                                                </div>
                                                            </div>

                                                            <div className="border-t border-slate-100 dark:border-slate-800 pt-2 flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                                                <span className="whitespace-nowrap">
                                                                    <strong className="text-slate-900 dark:text-white font-black">{chapsInMod.length}</strong> ch · <strong className="text-slate-900 dark:text-white font-black">{totalResources}</strong> topics
                                                                </span>
                                                                <span className={`text-[11px] font-black whitespace-nowrap ${theme.openText}`}>
                                                                    Open →
                                                                </span>
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                        );
                                    })}
                                </div>
                            )}

                            {/* ==================== VIEW B: COMPACT MODULE WORKSPACE (SINGLE-ACCORDION CHAPTERS + TOPIC CARDS) ==================== */}
                            {!hasSearch && currentView === 'dashboard' && (
                                <div className="space-y-3.5">
                                    {/* Compact Module Header + Instant Module Switcher + Chapter Quick-Jump */}
                                    {activeModule && (() => {
                                        const activeCatName = activeModuleParsed?.category || 'Specialized Modules';
                                        const activeTheme = getCategoryTheme(activeCatName);
                                        const siblingModules = groupedModules[activeCatName] || [];
                                        const switchToModule = (targetModId: string) => {
                                            setSelectedModuleId(targetModId);
                                            const chaps = getModuleChapters(targetModId);
                                            setExpandedChapters(chaps[0] ? { [chaps[0].id]: true } : {});
                                        };

                                        return (
                                        <div className={`p-3 sm:p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs space-y-2.5 ${activeTheme.cardAccent}`}>
                                            {/* Row 1: Back + Jump-to-any-Module Dropdown + Title + Actions */}
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <div className="flex flex-wrap items-center gap-2 min-w-0">
                                                    <button
                                                        type="button"
                                                        onClick={() => setCurrentView('landing')}
                                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer shrink-0"
                                                    >
                                                        <ArrowLeft className="size-3.5 stroke-[2.5]" />
                                                        <span>All</span>
                                                    </button>

                                                    {/* Instant Jump to ANY Module in ANY Category */}
                                                    <select
                                                        value={activeModule.id}
                                                        onChange={(e) => switchToModule(e.target.value)}
                                                        aria-label="Switch module"
                                                        className="max-w-[230px] sm:max-w-[280px] min-h-[30px] px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-black text-slate-900 dark:text-white focus:outline-none focus:border-[#ecb613] cursor-pointer"
                                                    >
                                                        {sortedCategories.map(cat => (
                                                            <optgroup key={cat} label={cat}>
                                                                {(groupedModules[cat] || []).map(m => (
                                                                    <option key={m.id} value={m.id}>
                                                                        {m.title}
                                                                    </option>
                                                                ))}
                                                            </optgroup>
                                                        ))}
                                                    </select>

                                                    <span className="text-[11px] font-semibold text-slate-400 shrink-0">
                                                        {moduleChapters.length} ch · {activeModuleLessons.length} topics
                                                    </span>
                                                </div>

                                                <div className="flex items-center gap-1.5 shrink-0">
                                                    {isSavingSequence && (
                                                        <span className="text-[10px] font-bold text-amber-600 animate-pulse mr-1">Saving…</span>
                                                    )}
                                                    <button
                                                        type="button"
                                                        onClick={(e) => openModuleModal(activeModule, activeModuleParsed?.category, e)}
                                                        className="min-h-[30px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                                                    >
                                                        <Edit2 className="size-3.5" />
                                                        <span className="hidden sm:inline">Edit</span>
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => openChapterModal(undefined, undefined, activeModule.id)}
                                                        className="min-h-[30px] inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-[#ecb613] hover:bg-amber-500 text-slate-950 font-black text-[11px] uppercase tracking-wide cursor-pointer"
                                                    >
                                                        <Plus className="size-3.5 stroke-[3]" />
                                                        <span>Chapter</span>
                                                    </button>
                                                </div>
                                            </div>

                                            {/* Row 2: 1-Click Sibling Module Switcher (e.g. Level 1 | Level 2 | Level 3 | Level 4) */}
                                            {siblingModules.length > 1 && (
                                                <div className="flex items-center gap-1.5 overflow-x-auto pt-2 border-t border-slate-100 dark:border-slate-800">
                                                    <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-slate-400 shrink-0 mr-1">
                                                        <span className={`size-2 rounded-full ${activeTheme.dot}`} />
                                                        <span>{activeCatName}:</span>
                                                    </span>
                                                    {siblingModules.map(sib => {
                                                        const isCurrent = sib.id === activeModule.id;
                                                        return (
                                                            <button
                                                                key={sib.id}
                                                                type="button"
                                                                onClick={() => switchToModule(sib.id)}
                                                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap border transition-all shrink-0 cursor-pointer ${
                                                                    isCurrent
                                                                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white shadow-2xs'
                                                                        : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                                                                }`}
                                                            >
                                                                {sib.title}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            )}

                                            {/* Row 3: Quick-Jump Chapter Pills (Single-Accordion) */}
                                            {moduleChapters.length > 1 && (
                                                <div className="flex items-center flex-wrap gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                                                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 shrink-0 mr-1">
                                                        Chapters:
                                                    </span>
                                                    {moduleChapters.map(chap => {
                                                        const isOpen = !!expandedChapters[chap.id];
                                                        const count = getChapterLessons(chap.id).length;
                                                        const cleanTitle = chap.title.replace(/^\s*Chapter\s*[-:]?\s*\d+\s*[-:]?\s*/i, '').trim();
                                                        return (
                                                            <button
                                                                key={chap.id}
                                                                type="button"
                                                                onClick={() => setExpandedChapters({ [chap.id]: true })}
                                                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap border transition-all shrink-0 cursor-pointer ${
                                                                    isOpen
                                                                        ? 'bg-amber-500/15 border-[#ecb613] text-amber-900 dark:text-[#ecb613]'
                                                                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                                                                }`}
                                                            >
                                                                <span className="font-mono text-[10px] opacity-75">Ch {chap.chapter_number}</span>
                                                                <span className="max-w-[140px] truncate">{cleanTitle}</span>
                                                                <span className="text-[10px] opacity-70">({count})</span>
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                        </div>
                                        );
                                    })()}

                                    {/* Single-Accordion Chapters with Topic Cards Grid */}
                                    <div className="space-y-2.5">
                                        {moduleChapters.length === 0 ? (
                                            <div className="p-8 text-center bg-white dark:bg-slate-900 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl text-slate-400">
                                                <p className="text-xs font-semibold">No chapters in this module yet.</p>
                                                <button
                                                    type="button"
                                                    onClick={() => openChapterModal(undefined, undefined, activeModule?.id)}
                                                    className="mt-2.5 inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-[#ecb613] text-slate-950 font-black text-xs cursor-pointer"
                                                >
                                                    <Plus className="size-3.5 stroke-[3]" />
                                                    <span>Add First Chapter</span>
                                                </button>
                                            </div>
                                        ) : (
                                            moduleChapters.map(chap => {
                                                const isOpen = !!expandedChapters[chap.id];
                                                const chapLessons = getChapterLessons(chap.id);

                                                return (
                                                    <div
                                                        key={chap.id}
                                                        onDragOver={(event) => {
                                                            event.preventDefault();
                                                            if (draggedChapterId && draggedChapterId !== chap.id) {
                                                                setDragOverChapterId(chap.id);
                                                            } else if (draggedLessonId) {
                                                                const targetLesson = lessons.find(l => l.id === draggedLessonId);
                                                                if (targetLesson && targetLesson.chapter_id !== chap.id) {
                                                                    setDragOverChapterId(chap.id);
                                                                }
                                                            }
                                                        }}
                                                        onDragLeave={() => setDragOverChapterId(current => current === chap.id ? null : current)}
                                                        onDrop={(event) => {
                                                            event.preventDefault();
                                                            if (draggedChapterId) {
                                                                void reorderChapter(draggedChapterId, chap.id);
                                                            } else if (draggedLessonId) {
                                                                void moveLessonToChapter(draggedLessonId, chap.id);
                                                            }
                                                            setDraggedChapterId(null);
                                                            setDraggedLessonId(null);
                                                            setDragOverChapterId(null);
                                                        }}
                                                        className={`rounded-xl border bg-white dark:bg-slate-900 overflow-hidden transition-colors ${
                                                            dragOverChapterId === chap.id
                                                                ? 'border-amber-500 ring-2 ring-amber-500/25'
                                                                : isOpen
                                                                    ? 'border-amber-300 dark:border-amber-600/60 shadow-xs'
                                                                    : 'border-slate-200 dark:border-slate-800'
                                                        } ${draggedChapterId === chap.id ? 'opacity-50' : ''}`}
                                                    >
                                                        {/* Chapter Header (Single-Accordion: opening one collapses others) */}
                                                        <div
                                                            onClick={() => setExpandedChapters(isOpen ? {} : { [chap.id]: true })}
                                                            role="button"
                                                            tabIndex={0}
                                                            aria-expanded={isOpen}
                                                            onKeyDown={(e) => {
                                                                if (e.key === 'Enter' || e.key === ' ') {
                                                                    e.preventDefault();
                                                                    setExpandedChapters(isOpen ? {} : { [chap.id]: true });
                                                                }
                                                            }}
                                                            className={`px-3 sm:px-4 py-2.5 flex items-center justify-between gap-2 cursor-pointer select-none transition-colors ${
                                                                isOpen
                                                                    ? 'bg-amber-50/60 dark:bg-amber-950/20'
                                                                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                                                            }`}
                                                        >
                                                            <div className="flex items-center gap-2 min-w-0 flex-1">
                                                                <div
                                                                    draggable={!isSavingSequence}
                                                                    onDragStart={(event) => {
                                                                        event.stopPropagation();
                                                                        setDraggedChapterId(chap.id);
                                                                        event.dataTransfer.effectAllowed = 'move';
                                                                        event.dataTransfer.setData('text/plain', chap.id);
                                                                    }}
                                                                    onDragEnd={() => {
                                                                        setDraggedChapterId(null);
                                                                        setDragOverChapterId(null);
                                                                    }}
                                                                    onClick={(e) => e.stopPropagation()}
                                                                    className="hidden sm:flex cursor-grab active:cursor-grabbing p-0.5 text-slate-300 hover:text-amber-500"
                                                                    title="Drag to reorder chapter"
                                                                >
                                                                    <GripVertical className="size-4" />
                                                                </div>
                                                                <ChevronRight className={`size-4 shrink-0 transition-transform duration-150 ${isOpen ? 'rotate-90 text-amber-500' : 'text-slate-400'}`} />
                                                                <span className="px-1.5 py-0.5 rounded bg-amber-500/12 border border-amber-500/20 text-[10px] font-black text-amber-700 dark:text-[#ecb613] shrink-0">
                                                                    Ch {chap.chapter_number}
                                                                </span>
                                                                <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate">
                                                                    {chap.title}
                                                                </h3>
                                                                <span className="text-[11px] font-semibold text-slate-400 shrink-0">
                                                                    ({chapLessons.length})
                                                                </span>
                                                            </div>

                                                            <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                                                                <button
                                                                    type="button"
                                                                    onClick={(e) => {
                                                                        setExpandedChapters({ [chap.id]: true });
                                                                        openLessonModal(chap.id, undefined, e, true);
                                                                    }}
                                                                    className="min-h-[28px] inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/12 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 text-[10px] font-extrabold cursor-pointer"
                                                                    title="Record audio topic"
                                                                >
                                                                    <Mic className="size-3" />
                                                                    <span className="hidden sm:inline">Audio</span>
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={(e) => {
                                                                        setExpandedChapters({ [chap.id]: true });
                                                                        openLessonModal(chap.id, undefined, e);
                                                                    }}
                                                                    className="min-h-[28px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#ecb613] hover:bg-amber-500 text-slate-950 text-[10px] font-black cursor-pointer"
                                                                    title="Add Topic"
                                                                >
                                                                    <Plus className="size-3 stroke-[2.5]" />
                                                                    <span>Topic</span>
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={(e) => openChapterModal(chap, e)}
                                                                    className="p-1.5 rounded-lg text-slate-400 hover:text-amber-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                                                    title="Edit Chapter"
                                                                >
                                                                    <Edit2 className="size-3.5" />
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        deleteChapter(chap.id, e);
                                                                    }}
                                                                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                                                                    title="Delete Chapter"
                                                                >
                                                                    <Trash2 className="size-3.5" />
                                                                </button>
                                                            </div>
                                                        </div>

                                                        {/* Topic Cards Grid (Clicking a card opens Topic Popup!) */}
                                                        {isOpen && (
                                                            <div className="p-3 sm:p-4 border-t border-slate-100 dark:border-slate-800">
                                                                {chapLessons.length === 0 ? (
                                                                    <div className="py-5 text-center text-xs text-slate-400 font-medium">
                                                                        No topics in this chapter yet.
                                                                        <button
                                                                            type="button"
                                                                            onClick={(e) => openLessonModal(chap.id, undefined, e)}
                                                                            className="ml-2 text-amber-600 dark:text-[#ecb613] font-bold hover:underline cursor-pointer"
                                                                        >
                                                                            + Add Topic
                                                                        </button>
                                                                    </div>
                                                                ) : (
                                                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                                                                        {chapLessons.map(lesson => {
                                                                            const isLinkClickable = !!lesson.link_url;
                                                                            const hasAttachment = !!lesson.material_url;
                                                                            const hasAudio = !!lesson.audio_url;
                                                                            const mediaInfo = getCurriculumMediaInfo(lesson);
                                                                            const cleanLessonDesc = stripHtml(lesson.description);

                                                                            return (
                                                                                <div
                                                                                    key={lesson.id}
                                                                                    draggable={true}
                                                                                    onDragStart={(event) => {
                                                                                        event.stopPropagation();
                                                                                        setDraggedLessonId(lesson.id);
                                                                                        event.dataTransfer.effectAllowed = 'move';
                                                                                        event.dataTransfer.setData('text/plain', lesson.id);
                                                                                    }}
                                                                                    onDragEnd={() => setDraggedLessonId(null)}
                                                                                    onClick={() => setSelectedLessonPreview(lesson)}
                                                                                    className={`group rounded-xl p-3.5 border border-slate-200 dark:border-slate-800 hover:border-[#ecb613] dark:hover:border-amber-500/60 hover:shadow-md bg-white dark:bg-slate-900 transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
                                                                                        draggedLessonId === lesson.id ? 'opacity-40' : ''
                                                                                    }`}
                                                                                >
                                                                                    <div className="space-y-1.5">
                                                                                        <div className="flex items-center justify-between gap-2">
                                                                                            <div className="flex items-center gap-1.5 min-w-0">
                                                                                                {getMaterialIcon(mediaInfo.mediaType || lesson.material_type, mediaInfo.hasMedia)}
                                                                                                <span className="text-[10px] font-black text-amber-600 dark:text-[#ecb613] uppercase font-mono">
                                                                                                    Topic {lesson.lesson_number}
                                                                                                </span>
                                                                                            </div>
                                                                                            <div
                                                                                                className="flex items-center gap-0.5 shrink-0"
                                                                                                onClick={(e) => e.stopPropagation()}
                                                                                            >
                                                                                                <button
                                                                                                    type="button"
                                                                                                    onClick={(e) => openLessonModal(chap.id, lesson, e)}
                                                                                                    className="p-1 rounded-md text-slate-400 hover:text-amber-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                                                                                    title="Edit Topic"
                                                                                                >
                                                                                                    <Edit2 className="size-3.5" />
                                                                                                </button>
                                                                                                <button
                                                                                                    type="button"
                                                                                                    onClick={(e) => {
                                                                                                        e.stopPropagation();
                                                                                                        deleteLesson(lesson.id, e);
                                                                                                    }}
                                                                                                    className="p-1 rounded-md text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                                                                                                    title="Delete Topic"
                                                                                                >
                                                                                                    <Trash2 className="size-3.5" />
                                                                                                </button>
                                                                                            </div>
                                                                                        </div>

                                                                                        <h4 className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white group-hover:text-amber-700 dark:group-hover:text-[#ecb613] leading-snug line-clamp-2">
                                                                                            {lesson.title}
                                                                                        </h4>
                                                                                        {cleanLessonDesc && cleanLessonDesc.toLowerCase() !== lesson.title.toLowerCase() && (
                                                                                            <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-snug">
                                                                                                {cleanLessonDesc}
                                                                                            </p>
                                                                                        )}
                                                                                    </div>

                                                                                    <div
                                                                                        className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800"
                                                                                        onClick={(e) => e.stopPropagation()}
                                                                                    >
                                                                                        <span className="text-[10px] font-semibold text-slate-400 truncate">
                                                                                            {mediaInfo.badgeLabel || (hasAttachment ? 'FILE' : hasAudio ? 'AUDIO' : isLinkClickable ? 'LINK' : 'NOTES')}
                                                                                            {hasAttachment && lesson.file_size ? ` · ${lesson.file_size}` : ''}
                                                                                        </span>
                                                                                        <div className="flex items-center gap-1 shrink-0">
                                                                                            {hasAudio && (
                                                                                                <button
                                                                                                    type="button"
                                                                                                    onClick={(e) => {
                                                                                                        e.stopPropagation();
                                                                                                        setMediaPreview({ type: 'audio', url: lesson.audio_url!, title: `${lesson.title} • Audio Demo` });
                                                                                                    }}
                                                                                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 hover:bg-amber-500/25 text-amber-800 dark:text-amber-300 text-[10px] font-extrabold cursor-pointer"
                                                                                                >
                                                                                                    <Music className="size-2.5" />
                                                                                                    <span>Audio</span>
                                                                                                </button>
                                                                                            )}
                                                                                            {hasAttachment && (
                                                                                                <button
                                                                                                    type="button"
                                                                                                    onClick={(e) => handlePlayPreview(lesson, e)}
                                                                                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/12 hover:bg-[#ecb613] text-amber-700 dark:text-[#ecb613] hover:text-slate-950 text-[10px] font-black cursor-pointer"
                                                                                                >
                                                                                                    <Play className="size-2.5 fill-current" />
                                                                                                    <span>Play</span>
                                                                                                </button>
                                                                                            )}
                                                                                            {isLinkClickable && (
                                                                                                <a
                                                                                                    href={lesson.link_url}
                                                                                                    target="_blank"
                                                                                                    rel="noopener noreferrer"
                                                                                                    onClick={(e) => e.stopPropagation()}
                                                                                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-bold"
                                                                                                >
                                                                                                    <ExternalLink className="size-2.5" />
                                                                                                    <span>Link</span>
                                                                                                </a>
                                                                                            )}
                                                                                        </div>
                                                                                    </div>
                                                                                </div>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                );
                                            })
                                        )}
                                    </div>
                                </div>
                            )}

                        </div>
                    </div>
                )}

                {/* ==================== MODAL OVERLAYS ==================== */}

                {/* 0. MODULE EDIT / ADD MODAL */}
                {activeModal === 'module' && (
                    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 select-none">
                        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 sm:p-6 max-w-lg w-full max-h-[calc(100dvh-2rem)] flex flex-col shadow-2xl animate-scaleIn text-slate-900 dark:text-slate-100">
                            <div className="flex justify-between items-center mb-4 shrink-0">
                                <h3 className="text-base font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 leading-none font-sans">
                                    {editingItem ? 'Edit Level / Module' : 'Create Level / Module'}
                                </h3>
                                <button 
                                    onClick={() => setActiveModal(null)} 
                                    className="p-2 min-w-[40px] min-h-[40px] flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full text-slate-400 transition-all"
                                    aria-label="Close modal"
                                >
                                    <X className="size-5" />
                                </button>
                            </div>
                            
                            <form onSubmit={saveModule} className="flex-1 overflow-y-auto space-y-4 text-left pr-1.5 min-h-0">
                                <div className="space-y-1.5">
                                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest leading-none font-mono">
                                        Level / Module Title
                                    </label>
                                    <input 
                                        type="text" 
                                        required
                                        className="w-full px-4 py-3 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 focus:ring-2 focus:ring-[#ecb613] outline-none text-xs font-semibold"
                                        placeholder="e.g. Level 5 - Professional Master"
                                        value={moduleForm.title}
                                        onChange={e => setModuleForm(prev => ({ ...prev, title: e.target.value }))}
                                    />
                                </div>

                                <div className="space-y-1.5">
                                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest leading-none font-mono">
                                        Headline / Category Name
                                    </label>
                                    <input 
                                        type="text" 
                                        required
                                        className="w-full px-4 py-3 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 focus:ring-2 focus:ring-[#ecb613] outline-none text-xs font-semibold mb-1.5"
                                        placeholder="e.g. Proficiency Levels, Specialized Modules, Composition Modules"
                                        value={moduleForm.category}
                                        onChange={e => setModuleForm(prev => ({ ...prev, category: e.target.value }))}
                                    />
                                    {/* Quick Select Tags */}
                                    <div className="flex flex-wrap gap-2 mt-1">
                                        {Object.keys(groupedModules).map(catName => (
                                            <button
                                                key={catName}
                                                type="button"
                                                onClick={() => setModuleForm(prev => ({ ...prev, category: catName }))}
                                                className={`px-3 py-1.5 text-xs font-semibold rounded-xl border transition-all min-h-[32px] flex items-center ${
                                                    moduleForm.category === catName
                                                        ? 'bg-amber-500/15 border-amber-500 text-[#d97706]'
                                                        : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                                                }`}
                                            >
                                                {catName}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <div className="space-y-1.5">
                                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest leading-none font-mono">
                                        Module Description
                                    </label>
                                    <RichTextEditor
                                        value={moduleForm.description}
                                        onChange={val => setModuleForm(prev => ({ ...prev, description: val }))}
                                        placeholder="Brief foundation summary or composition focus details..."
                                    />
                                </div>

                                <div className="space-y-1.5">
                                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest leading-none font-mono">
                                        Order Rank Number (module_number)
                                    </label>
                                    <input 
                                        type="number" 
                                        required
                                        className="w-full px-4 py-3 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 focus:ring-2 focus:ring-[#ecb613] outline-none text-xs font-semibold"
                                        placeholder="e.g. 5 or 105"
                                        value={moduleForm.module_number}
                                        onChange={e => setModuleForm(prev => ({ ...prev, module_number: Number(e.target.value) }))}
                                    />
                                </div>

                                <button 
                                    type="submit" 
                                    className="w-full py-3.5 min-h-[44px] bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 text-white font-black rounded-xl shadow-lg transition-all active:scale-98 text-xs tracking-wider uppercase leading-none"
                                >
                                    {editingItem ? 'Save Updates' : 'Add Module'}
                                </button>
                            </form>
                        </div>
                    </div>
                )}

                {/* 0.1 CATEGORY RENAME MODAL */}
                {activeModal === 'category' && (
                    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 select-none">
                        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 sm:p-6 max-w-md w-full shadow-2xl animate-scaleIn text-slate-900 dark:text-slate-100 space-y-4 max-h-[calc(100dvh-2rem)] overflow-y-auto">
                            <div className="flex justify-between items-center">
                                <h3 className="text-base font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 leading-none font-sans">
                                    Rename Headline Category
                                </h3>
                                <button 
                                    onClick={() => setActiveModal(null)} 
                                    className="p-2 min-w-[40px] min-h-[40px] flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full text-slate-400 transition-all"
                                    aria-label="Close modal"
                                >
                                    <X className="size-5" />
                                </button>
                            </div>
                            
                            <form onSubmit={saveCategoryRename} className="space-y-4 text-left">
                                <div className="space-y-2">
                                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest leading-none font-mono">
                                        Headline Title Name
                                    </label>
                                    <input 
                                        type="text" 
                                        required
                                        className="w-full px-4 py-3 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 focus:ring-2 focus:ring-[#ecb613] outline-none text-xs font-semibold"
                                        placeholder="e.g. Proficiency Levels"
                                        value={categoryForm.newName}
                                        onChange={e => setCategoryForm(prev => ({ ...prev, newName: e.target.value }))}
                                    />
                                    <p className="text-[10px] font-medium text-slate-450 leading-relaxed dark:text-slate-400 mt-1">
                                        * Note: This will rename the headline grouping for all levels and modules currently placed under <span className="font-bold text-[#d97706]">"{categoryForm.oldName}"</span>.
                                    </p>
                                </div>

                                <button 
                                    type="submit" 
                                    className="w-full py-3.5 min-h-[44px] bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 text-white font-black rounded-xl shadow-lg transition-all active:scale-98 text-xs tracking-wider uppercase leading-none font-sans"
                                >
                                    Rename Headline
                                </button>
                            </form>
                        </div>
                    </div>
                )}

                {/* 1. CHAPTER EDIT MODAL */}
                {activeModal === 'chapter' && (
                    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
                        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 sm:p-6 max-w-lg w-full max-h-[calc(100dvh-2rem)] flex flex-col shadow-2xl animate-scaleIn text-slate-900 dark:text-slate-100">
                            <div className="flex justify-between items-center select-none mb-4 shrink-0">
                                <h3 className="text-base font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 leading-none">
                                    {editingItem ? 'Edit Chapter Heads Up' : 'Add New Chapter'}
                                </h3>
                                <button 
                                    onClick={() => setActiveModal(null)} 
                                    className="p-2 min-w-[40px] min-h-[40px] flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full text-slate-400 transition-all"
                                    aria-label="Close modal"
                                >
                                    <X className="size-5" />
                                </button>
                            </div>
                            
                            <form onSubmit={saveChapter} className="flex-1 overflow-y-auto space-y-4 text-left pr-1.5 min-h-0">
                                <div className="space-y-1.5">
                                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest leading-none">Chapter Title</label>
                                    <input 
                                        type="text" 
                                        required
                                        className="w-full px-4 py-3 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 focus:ring-2 focus:ring-[#ecb613] outline-none text-xs font-semibold"
                                        placeholder="e.g. Introduction to Flute"
                                        value={chapterForm.title}
                                        onChange={e => setChapterForm(prev => ({ ...prev, title: e.target.value }))}
                                    />
                                </div>

                                <div className="space-y-1.5">
                                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest leading-none">Chapter Sequence</label>
                                    <input
                                        type="number"
                                        min="1"
                                        step="1"
                                        required
                                        className="w-full px-4 py-3 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 focus:ring-2 focus:ring-[#ecb613] outline-none text-xs font-semibold"
                                        value={chapterForm.chapter_number}
                                        onChange={e => setChapterForm(prev => ({ ...prev, chapter_number: Math.max(1, Number(e.target.value) || 1) }))}
                                    />
                                    <p className="text-[10px] text-slate-400">This controls the chapter's position. Moving chapters will update this number automatically.</p>
                                </div>

                                <div className="space-y-1.5">
                                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest leading-none">
                                        Chapter Heads Up / Introduction Bullets
                                    </label>
                                    <RichTextEditor
                                        value={chapterForm.description}
                                        onChange={val => setChapterForm(prev => ({ ...prev, description: val }))}
                                        placeholder="What is the Flute? Introduction to the Indian bamboo flute, importance of flute in Indian music..."
                                    />
                                </div>

                                <button 
                                    type="submit" 
                                    className="w-full py-3.5 min-h-[44px] bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 text-white font-black rounded-xl shadow-lg transition-all active:scale-98 text-xs tracking-wider uppercase leading-none"
                                >
                                    {editingItem ? 'Save Updates' : 'Add Chapter'}
                                </button>
                            </form>
                        </div>
                    </div>
                )}

                {/* 2. SIMPLE TOPIC LESSON CARD EDIT MODAL (Headline, Description, Attachment upload, Link) */}
                {activeModal === 'lesson' && (
                    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
                        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 sm:p-6 max-w-lg w-full max-h-[calc(100dvh-2rem)] flex flex-col shadow-2xl animate-scaleIn text-slate-900 dark:text-slate-100">
                            <div className="flex justify-between items-center select-none mb-4 shrink-0">
                                <h3 className="text-base font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 leading-none">
                                    {editingItem ? 'Edit Topic Material' : 'Add Topic Material'}
                                </h3>
                                <button 
                                    onClick={() => { setActiveModal(null); setShowAudioRecorder(false); }} 
                                    className="p-2 min-w-[40px] min-h-[40px] flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full text-slate-400 transition-all"
                                    aria-label="Close modal"
                                >
                                    <X className="size-5" />
                                </button>
                            </div>
                            
                            <form onSubmit={saveLesson} className="flex-1 overflow-y-auto space-y-4 text-left pr-1.5 min-h-0">
                                
                                {/* Field 1: Headline */}
                                <div className="space-y-1.5">
                                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest leading-none">
                                        1. Headline (Title)
                                    </label>
                                    <input 
                                        type="text" 
                                        required
                                        className="w-full px-4 py-3 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 focus:ring-2 focus:ring-[#ecb613] outline-none text-xs font-semibold"
                                        placeholder="e.g. Rhythm Practice Patterns"
                                        value={lessonForm.title}
                                        onChange={e => setLessonForm(prev => ({ ...prev, title: e.target.value }))}
                                    />
                                </div>

                                {/* Topic Sequence Number */}
                                <div className="space-y-1.5">
                                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest leading-none">
                                        Topic Sequence Number (Order)
                                    </label>
                                    <input 
                                        type="number" 
                                        required
                                        min={1}
                                        className="w-full px-4 py-3 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 focus:ring-2 focus:ring-[#ecb613] outline-none text-xs font-semibold"
                                        placeholder="e.g. 1 or 2"
                                        value={lessonForm.lesson_number}
                                        onChange={e => setLessonForm(prev => ({ ...prev, lesson_number: Number(e.target.value) }))}
                                    />
                                </div>

                                {/* Field 2: Description */}
                                <div className="space-y-1.5">
                                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest leading-none">
                                        2. Description
                                    </label>
                                    <RichTextEditor
                                        value={lessonForm.description}
                                        onChange={val => setLessonForm(prev => ({ ...prev, description: val }))}
                                        placeholder="Using 4/4 rhythm with metronome."
                                    />
                                </div>

                                {/* Field 3: Attachment File Uploader (File, Image, PDF, Video) */}
                                <div className="space-y-2.5">
                                    <div className="flex items-center justify-between">
                                        <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest leading-none">
                                            3. Attachment File (PDF, Image, Video, Sheet Music)
                                        </label>
                                        {lessonForm.material_url && (
                                            <span className="text-[9px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-800">
                                                {lessonForm.material_type} Attached
                                            </span>
                                        )}
                                    </div>
                                    
                                    <label className="flex flex-col items-center justify-center p-3.5 border border-dashed border-slate-300 dark:border-slate-700 hover:border-amber-400 dark:hover:border-amber-500 rounded-xl cursor-pointer bg-slate-50/50 dark:bg-slate-950/20 transition-all select-none text-center group">
                                        <UploadCloud className="size-5 text-slate-400 group-hover:text-amber-500 mb-1 transition-colors" />
                                        <span className="text-[10px] font-extrabold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                                            {lessonForm.material_url ? 'Replace Learning File' : 'Upload File'}
                                        </span>
                                        <span className="text-[9px] text-slate-400">PDF, Notation Image, Sheet Music, Video</span>
                                        <input 
                                            type="file" 
                                            className="hidden"
                                            accept=".pdf,video/*,image/*,.mp4,.mov,.m4v,.mkv,.png,.jpg,.jpeg,.webp,.svg"
                                            onChange={handleFileUpload}
                                        />
                                    </label>

                                    {uploadProgress !== null && (
                                        <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden">
                                            <div className="bg-[#ecb613] h-1.5 transition-all duration-300" style={{ width: `${uploadProgress}%` }} />
                                        </div>
                                    )}

                                    {lessonForm.material_url && (
                                        <div className="p-3 bg-slate-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800 rounded-xl flex items-center justify-between gap-4 text-[10px] font-bold font-mono text-slate-400 select-all">
                                            <div className="flex items-center gap-2 truncate pr-2 min-w-0">
                                                {lessonForm.material_type === 'audio' ? (
                                                    <Music className="size-4 text-amber-500 shrink-0" />
                                                ) : (
                                                    <FileText className="size-4 text-slate-400 shrink-0" />
                                                )}
                                                <span className="truncate leading-none">{lessonForm.file_name || lessonForm.material_url}</span>
                                            </div>
                                            <div className="flex items-center gap-2 shrink-0">
                                                <button 
                                                    type="button" 
                                                    onClick={() => setMediaPreview({ type: lessonForm.material_type, url: lessonForm.material_url, title: lessonForm.title || 'Attachment Preview' })}
                                                    className="px-2.5 py-1 bg-amber-500/10 hover:bg-amber-500/20 text-amber-600 dark:text-amber-400 rounded-lg text-[10px] font-bold transition-all flex items-center gap-1 cursor-pointer"
                                                >
                                                    <Play className="size-3" />
                                                    Preview Attachment
                                                </button>
                                                <button 
                                                    type="button" 
                                                    onClick={() => setLessonForm(prev => ({ ...prev, material_url: '', file_name: '', file_size: '', duration: '', material_type: 'file' }))}
                                                    className="p-1 hover:bg-red-500/10 rounded-lg text-red-500 transition-all shrink-0 cursor-pointer"
                                                    title="Remove attachment"
                                                >
                                                    <X className="size-3.5" />
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>

                                {/* Field 4: Recorded Audio / Voice Guide (Separated Live Mic Recording & Upload) */}
                                <div className="space-y-2.5">
                                    <div className="flex items-center justify-between">
                                        <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest leading-none">
                                            4. Recorded Audio / Voice Guide
                                        </label>
                                        {lessonForm.audio_url && (
                                            <span className="text-[9px] font-bold uppercase tracking-wider text-amber-700 bg-amber-100 dark:text-amber-300 dark:bg-amber-950/60 px-2 py-0.5 rounded-full border border-amber-300 dark:border-amber-700 flex items-center gap-1">
                                                <Music className="size-2.5" /> Audio Attached
                                            </span>
                                        )}
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                        <button
                                            type="button"
                                            onClick={() => setShowAudioRecorder(prev => !prev)}
                                            className={`flex flex-col items-center justify-center p-3.5 border border-dashed rounded-xl cursor-pointer transition-all select-none text-center group ${
                                                showAudioRecorder
                                                    ? 'border-amber-500 bg-amber-500/10 text-amber-600 dark:text-amber-400 ring-2 ring-amber-400/20'
                                                    : 'border-slate-300 dark:border-slate-700 hover:border-amber-400 dark:hover:border-amber-500 bg-slate-50/50 dark:bg-slate-950/20 text-slate-700 dark:text-slate-300'
                                            }`}
                                        >
                                            <Mic className={`size-5 mb-1 transition-transform group-hover:scale-110 ${showAudioRecorder ? 'text-amber-500' : 'text-slate-400'}`} />
                                            <span className="text-[10px] font-extrabold uppercase tracking-wider">
                                                {showAudioRecorder ? 'Hide Audio Recorder' : lessonForm.audio_url ? 'Re-record Audio Guide' : 'Record Audio Guide'}
                                            </span>
                                            <span className="text-[9px] text-slate-400">Live mic recording</span>
                                        </button>

                                        <label className="flex flex-col items-center justify-center p-3.5 border border-dashed border-slate-300 dark:border-slate-700 hover:border-amber-400 dark:hover:border-amber-500 rounded-xl cursor-pointer bg-slate-50/50 dark:bg-slate-950/20 transition-all select-none text-center group">
                                            <UploadCloud className="size-5 text-slate-400 group-hover:text-amber-500 mb-1 transition-colors" />
                                            <span className="text-[10px] font-extrabold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                                                {lessonForm.audio_url ? 'Replace Audio File' : 'Upload Audio File'}
                                            </span>
                                            <span className="text-[9px] text-slate-400">MP3, WAV, M4A, WebM</span>
                                            <input 
                                                type="file" 
                                                className="hidden"
                                                accept="audio/*,.mp3,.wav,.m4a,.ogg,.webm,.aac,.flac"
                                                onChange={handleAudioFileUpload}
                                            />
                                        </label>
                                    </div>

                                    {/* Embedded In-Browser Audio Recorder */}
                                    {showAudioRecorder && (
                                        <div className="p-3 bg-amber-50/60 dark:bg-slate-800/80 rounded-2xl border border-amber-300/60 dark:border-amber-500/30 animate-in fade-in duration-200">
                                            <AudioRecorderWidget
                                                onAudioRecorded={async (recordedFile) => {
                                                    await uploadAudioFile(recordedFile);
                                                    setShowAudioRecorder(false);
                                                }}
                                                onCancel={() => setShowAudioRecorder(false)}
                                                label="Record Audio Guide"
                                            />
                                        </div>
                                    )}

                                    {audioUploadProgress !== null && (
                                        <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden">
                                            <div className="bg-[#ecb613] h-1.5 transition-all duration-300" style={{ width: `${audioUploadProgress}%` }} />
                                        </div>
                                    )}

                                    {lessonForm.audio_url && (
                                        <div className="p-3 bg-amber-50/60 dark:bg-slate-800/40 border border-amber-200/70 dark:border-amber-500/30 rounded-xl flex items-center justify-between gap-4 text-[10px] font-bold font-mono text-slate-600 dark:text-slate-300">
                                            <div className="flex items-center gap-2 truncate pr-2 min-w-0">
                                                <Music className="size-4 text-amber-500 shrink-0" />
                                                <span className="truncate leading-none">Recorded Audio Demo</span>
                                            </div>
                                            <div className="flex items-center gap-2 shrink-0">
                                                <audio controls src={lessonForm.audio_url} preload="metadata" aria-label="Recorded Audio Demo" className="h-7 w-40 sm:w-48" />
                                                <button 
                                                    type="button" 
                                                    onClick={() => setLessonForm(prev => ({ ...prev, audio_url: '' }))}
                                                    className="p-1 hover:bg-red-500/10 rounded-lg text-red-500 transition-all shrink-0 cursor-pointer"
                                                    title="Remove audio recording"
                                                    aria-label="Remove audio guide"
                                                >
                                                    <X className="size-3.5" />
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>

                                {/* Field 5: Clickable Link */}
                                <div className="space-y-1.5">
                                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest leading-none">
                                        5. Clickable Link (URL)
                                    </label>
                                    <div className="relative">
                                        <Globe className="size-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                                        <input 
                                            type="url" 
                                            className="w-full pl-9 pr-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 focus:ring-2 focus:ring-[#ecb613] outline-none text-xs font-semibold"
                                            placeholder="https://example.com/practice-routine"
                                            value={lessonForm.link_url}
                                            onChange={e => setLessonForm(prev => ({ ...prev, link_url: e.target.value }))}
                                        />
                                    </div>
                                </div>

                                {/* Field 6: Learning Checklist */}
                                <div className="space-y-1.5">
                                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest leading-none">
                                        6. Learning Checklist Requirements (One per line)
                                    </label>
                                    <textarea 
                                        rows={4}
                                        className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 focus:ring-2 focus:ring-[#ecb613] outline-none text-xs font-medium leading-relaxed font-sans"
                                        placeholder="e.g.&#10;Structure of the bamboo flute&#10;Blowing hole and finger holes&#10;How sound is produced"
                                        value={lessonForm.bullet_points_text}
                                        onChange={e => setLessonForm(prev => ({ ...prev, bullet_points_text: e.target.value }))}
                                    />
                                </div>

                                <button 
                                    type="submit" 
                                    className="w-full py-3.5 min-h-[44px] bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 text-white font-black rounded-xl shadow-lg transition-all active:scale-98 text-xs tracking-wider uppercase leading-none"
                                >
                                    {editingItem ? 'Save Updates' : 'Add Material'}
                                </button>
                            </form>
                        </div>
                    </div>
                )}

                {/* 3. INTERACTIVE MEDIA PREVIEWER OVERLAY */}
                {mediaPreview && (
                    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex items-center justify-center p-4">
                        {(() => {
                            const cleanUrl = (mediaPreview.url || '').toLowerCase().split('?')[0];
                            const isDocOrImage = mediaPreview.type === 'pdf' || 
                                                 mediaPreview.type === 'image' || 
                                                 cleanUrl.endsWith('.pdf') || 
                                                 /\.(png|jpe?g|gif|svg|webp)$/.test(cleanUrl);
                            
                            return (
                                <div className={`bg-slate-900 border border-slate-800 rounded-3xl p-6 ${isDocOrImage ? 'max-w-5xl h-[85vh]' : 'max-w-3xl'} w-full shadow-2xl text-white flex flex-col space-y-4 animate-scaleIn`}>
                                    <div className="flex justify-between items-center select-none shrink-0">
                                        <h4 className="font-extrabold text-sm tracking-wide truncate pr-4 uppercase text-amber-500 font-mono flex items-center gap-2">
                                            {mediaPreview.type === 'image' || /\.(png|jpe?g|gif|svg|webp)$/.test(cleanUrl) ? (
                                                <ImageIcon className="size-4 text-emerald-400" />
                                            ) : (
                                                <FileText className="size-4 text-red-400" />
                                            )}
                                            Previewing: {mediaPreview.title}
                                        </h4>
                                        <div className="flex items-center gap-2">
                                            {isDocOrImage && (
                                                <a 
                                                    href={mediaPreview.url} 
                                                    target="_blank" 
                                                    rel="noopener noreferrer"
                                                    className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5"
                                                >
                                                    <ExternalLink className="size-3.5" />
                                                    Open Full View
                                                </a>
                                            )}
                                            <button 
                                                onClick={() => setMediaPreview(null)} 
                                                className="p-2 hover:bg-slate-800 rounded-full text-slate-400 hover:text-white transition-all"
                                            >
                                                <X className="size-5" />
                                            </button>
                                        </div>
                                    </div>
                                    
                                    {/* Interactive Protected Media Frame */}
                                    <div className={`w-full flex-1 ${isDocOrImage ? 'h-full min-h-0' : 'aspect-video'} bg-black rounded-2xl overflow-hidden border border-slate-800 flex items-center justify-center relative select-none`}>
                                        <SecureCurriculumMaterial 
                                            url={mediaPreview.url} 
                                            title={mediaPreview.title} 
                                            materialType={mediaPreview.type} 
                                            viewerName={teacherProfile?.name} 
                                            viewerEmail={teacherProfile?.email} 
                                            showWatermark={false} 
                                        />
                                    </div>
                                </div>
                            );
                        })()}
                    </div>
                )}

                {/* 4. PREMIUM TOPIC CARD DETAILED POPUP MODAL */}
                {selectedLessonPreview && (() => {
                    const previewMedia = getCurriculumMediaInfo(selectedLessonPreview);
                    return (
                    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
                        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 md:p-8 max-w-xl w-full shadow-2xl space-y-6 text-left animate-scaleIn select-none max-h-[90vh] overflow-y-auto">
                            <div className="flex justify-between items-start gap-4">
                                <div className="space-y-1">
                                    <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-amber-500/10 border border-amber-500/20 rounded-full text-[10px] text-amber-600 dark:text-amber-400 font-extrabold tracking-wide uppercase leading-none">
                                        {getMaterialIcon(previewMedia.mediaType || selectedLessonPreview.material_type, previewMedia.hasMedia)}
                                        <span>Topic {selectedLessonPreview.lesson_number}{previewMedia.hasMedia && previewMedia.mediaType ? ` • ${previewMedia.mediaType.toUpperCase()}` : ''}</span>
                                    </div>
                                    <h3 className="text-xl md:text-2xl font-black text-slate-900 dark:text-white leading-tight font-sans">
                                        {selectedLessonPreview.title}
                                    </h3>
                                </div>
                                <button 
                                    onClick={() => setSelectedLessonPreview(null)} 
                                    className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-white transition-all shrink-0"
                                >
                                    <X className="size-5" />
                                </button>
                            </div>

                            {/* Description Section */}
                            <div className="space-y-1">
                                <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest leading-none font-mono">Overview & Description</h4>
                                <div 
                                     className="text-xs md:text-sm text-slate-600 dark:text-slate-300 font-medium leading-relaxed tutorial-content max-w-none"
                                     dangerouslySetInnerHTML={{ __html: sanitizeHtml(selectedLessonPreview.description || '') }}
                                 />
                            </div>

                            {/* Bullet Points Requirements (Checklist/Key details) */}
                            {selectedLessonPreview.bullet_points && selectedLessonPreview.bullet_points.length > 0 && (
                                <div className="space-y-2">
                                    <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest leading-none font-mono">Learning checklist requirements</h4>
                                    <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/30 border border-slate-100 dark:border-slate-850/60 space-y-2.5">
                                        {selectedLessonPreview.bullet_points.map((point, idx) => (
                                            <div key={idx} className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 font-semibold leading-normal">
                                                <span className="w-4 h-4 rounded bg-amber-500/10 border border-amber-500/20 text-[#d97706] flex items-center justify-center shrink-0 mt-0.5">
                                                    ✓
                                                </span>
                                                <span>{point}</span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Attachment Details pill / row */}
                            {(selectedLessonPreview.material_url || previewMedia.audioUrl) && (
                                <div className="flex flex-wrap items-center gap-3 select-none text-[10px] font-extrabold font-mono text-slate-400 uppercase tracking-wider">
                                    {selectedLessonPreview.material_url && previewMedia.hasMedia && previewMedia.badgeLabel && (
                                        <span className="px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-750 text-slate-600 dark:text-slate-300">
                                            {previewMedia.badgeLabel}
                                        </span>
                                    )}
                                    {selectedLessonPreview.file_name && (
                                        <span className="px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 truncate max-w-[200px]">
                                            📁 {selectedLessonPreview.file_name}
                                        </span>
                                    )}
                                    {selectedLessonPreview.file_size && (
                                        <span className="px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-750 text-slate-600 dark:text-slate-300">
                                            💾 {selectedLessonPreview.file_size}
                                        </span>
                                    )}
                                    {previewMedia.audioUrl && (
                                        <span className="px-3 py-1.5 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-300 flex items-center gap-1">
                                            <Music className="size-3 text-amber-600" /> Audio Demo Attached
                                        </span>
                                    )}
                                </div>
                            )}

                            {/* Recorded Audio Demo Player */}
                            {previewMedia.audioUrl && (
                                <div className="p-3.5 bg-amber-50/70 dark:bg-slate-800/80 border border-amber-200/80 dark:border-amber-500/30 rounded-2xl space-y-1.5">
                                    <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                                        <span className="flex items-center gap-1.5">
                                            <Music className="size-3.5 text-amber-600" />
                                            Voice / Audio Guide
                                        </span>
                                    </div>
                                    <audio controls src={previewMedia.audioUrl} preload="metadata" aria-label="Topic Voice Guide" className="w-full h-8" />
                                </div>
                            )}

                            {/* Action Buttons */}
                            <div className="flex flex-col sm:flex-row gap-3 pt-2">
                                {selectedLessonPreview.material_url && (!previewMedia.isAudio || selectedLessonPreview.audio_url) && (
                                    <button 
                                        onClick={(e) => {
                                            setSelectedLessonPreview(null);
                                            handlePlayPreview(selectedLessonPreview, e);
                                        }}
                                        className="flex-1 py-3 px-4 bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 text-slate-950 hover:text-white font-black rounded-2xl shadow-md transition-all active:scale-98 text-xs tracking-wider uppercase leading-none inline-flex items-center justify-center gap-1.5"
                                    >
                                        <Play className="size-4 fill-current" />
                                        <span>View Attachment</span>
                                    </button>
                                )}
                                
                                {selectedLessonPreview.link_url && (
                                    <a 
                                        href={selectedLessonPreview.link_url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="flex-1 py-3 px-4 bg-amber-500/10 hover:bg-amber-500/20 text-[#d97706] font-black rounded-2xl border border-amber-500/20 shadow-xs transition-all active:scale-98 text-xs tracking-wider uppercase leading-none inline-flex items-center justify-center gap-1.5"
                                    >
                                        <ExternalLink className="size-4" />
                                        <span>Open Link</span>
                                    </a>
                                )}
                                
                                <button 
                                    onClick={(e) => {
                                        setSelectedLessonPreview(null);
                                        openLessonModal(selectedLessonPreview.chapter_id, selectedLessonPreview, e);
                                    }}
                                    className="flex-1 py-3 px-4 bg-slate-100 dark:bg-slate-800 hover:bg-[#ecb613] hover:text-slate-950 text-slate-800 dark:text-slate-200 font-black rounded-2xl shadow-xs border border-slate-200 dark:border-slate-700 transition-all active:scale-98 text-xs tracking-wider uppercase leading-none inline-flex items-center justify-center gap-1.5"
                                >
                                    <Edit2 className="size-4" />
                                    <span>Edit Details</span>
                                </button>
                            </div>
                        </div>
                    </div>
                    );
                })()}

                {/* 5. PREMIUM RECYCLE BIN MODAL */}
                {showTrashModal && (
                    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 select-none">
                        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 max-w-lg w-full max-h-[80vh] flex flex-col shadow-2xl animate-scaleIn text-slate-900 dark:text-slate-100">
                            <div className="flex justify-between items-center mb-2 shrink-0">
                                <div className="flex items-center gap-2">
                                    <Trash2 className="size-5 text-[#d97706]" />
                                    <h3 className="text-sm font-black uppercase tracking-wider text-slate-700 dark:text-slate-300 font-mono">
                                        Recycle Bin
                                    </h3>
                                </div>
                                <div className="flex items-center gap-2">
                                    {(trashLessons.length > 0 || trashChapters.length > 0) && (
                                        <button 
                                            onClick={clearTrash}
                                            className="text-[10px] font-bold text-red-500 hover:text-red-650 transition-colors uppercase tracking-wider mr-2"
                                        >
                                            Empty Bin
                                        </button>
                                    )}
                                    <button 
                                        onClick={() => setShowTrashModal(false)} 
                                        className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full text-slate-400 transition-all"
                                    >
                                        <X className="size-4" />
                                    </button>
                                </div>
                            </div>

                            {/* Tab Selectors */}
                            <div className="flex border-b border-slate-100 dark:border-slate-800/80 mb-4 shrink-0 text-xs font-bold font-mono">
                                <button
                                    onClick={() => setActiveTrashTab('topics')}
                                    className={`flex-1 py-2.5 transition-all border-b-2 uppercase tracking-wider ${activeTrashTab === 'topics' ? 'border-[#ecb613] text-amber-500 font-extrabold' : 'border-transparent text-slate-400'}`}
                                >
                                    Topics ({trashLessons.length})
                                </button>
                                <button
                                    onClick={() => setActiveTrashTab('chapters')}
                                    className={`flex-1 py-2.5 transition-all border-b-2 uppercase tracking-wider ${activeTrashTab === 'chapters' ? 'border-[#ecb613] text-amber-500 font-extrabold' : 'border-transparent text-slate-400'}`}
                                >
                                    Chapters ({trashChapters.length})
                                </button>
                            </div>

                            {/* Content */}
                            <div className="flex-1 overflow-y-auto space-y-3 pr-1 text-left">
                                {activeTrashTab === 'topics' ? (
                                    trashLessons.length === 0 ? (
                                        <div className="py-12 text-center text-slate-400">
                                            <Trash2 className="size-10 stroke-[1.2] mx-auto mb-2 opacity-30" />
                                            <p className="text-xs font-semibold">No deleted topics in Recycle Bin.</p>
                                        </div>
                                    ) : (
                                        trashLessons.map((lesson) => {
                                            const chap = chapters.find(c => c.id === lesson.chapter_id);
                                            const mod = chap ? modules.find(m => m.id === chap.module_id) : null;
                                            const mediaInfo = getCurriculumMediaInfo(lesson);
                                            
                                            return (
                                                <div 
                                                    key={lesson.id}
                                                    className="p-4 rounded-2xl border border-slate-150 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/20 flex items-center justify-between gap-4 transition-all"
                                                >
                                                    <div className="min-w-0 space-y-1">
                                                        <div className="flex items-center gap-2 flex-wrap">
                                                            {getMaterialIcon(mediaInfo.mediaType || lesson.material_type, mediaInfo.hasMedia)}
                                                            <h4 className="font-extrabold text-xs text-slate-900 dark:text-white leading-tight truncate max-w-[180px]">
                                                                {lesson.title}
                                                            </h4>
                                                        </div>
                                                        {chap && (
                                                            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wide font-mono truncate leading-none">
                                                                {mod?.title.split(':')[0] || 'Curriculum'} • {chap.title}
                                                            </p>
                                                        )}
                                                    </div>

                                                    <div className="flex items-center gap-1.5 shrink-0">
                                                        <button
                                                            onClick={() => restoreLesson(lesson.id)}
                                                            className="p-2 hover:bg-emerald-500/10 rounded-xl text-emerald-600 hover:text-emerald-500 transition-all font-semibold"
                                                            title="Restore topic to chapter"
                                                        >
                                                            <RefreshCw className="size-3.5" />
                                                        </button>
                                                        <button
                                                            onClick={() => permanentlyDeleteLesson(lesson.id)}
                                                            className="p-2 hover:bg-red-500/10 rounded-xl text-slate-400 hover:text-red-500 transition-all"
                                                            title="Delete permanently"
                                                        >
                                                            <Trash2 className="size-3.5" />
                                                        </button>
                                                    </div>
                                                </div>
                                            );
                                        })
                                    )
                                ) : (
                                    trashChapters.length === 0 ? (
                                        <div className="py-12 text-center text-slate-400">
                                            <Trash2 className="size-10 stroke-[1.2] mx-auto mb-2 opacity-30" />
                                            <p className="text-xs font-semibold">No deleted chapters in Recycle Bin.</p>
                                        </div>
                                    ) : (
                                        trashChapters.map((chap) => {
                                            const mod = modules.find(m => m.id === chap.module_id);
                                            const nestedLessonsCount = trashLessons.filter(l => l.chapter_id === chap.id).length;
                                            
                                            return (
                                                <div 
                                                    key={chap.id}
                                                    className="p-4 rounded-2xl border border-slate-150 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/20 flex items-center justify-between gap-4 transition-all"
                                                >
                                                    <div className="min-w-0 space-y-1">
                                                        <div className="flex items-center gap-2 flex-wrap">
                                                            <BookOpen className="size-4.5 text-amber-500" />
                                                            <h4 className="font-extrabold text-xs text-slate-900 dark:text-white leading-tight truncate max-w-[180px]">
                                                                {chap.title}
                                                            </h4>
                                                        </div>
                                                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wide font-mono truncate leading-none">
                                                            {mod?.title.split(':')[0] || 'Level'} • {nestedLessonsCount} {nestedLessonsCount === 1 ? 'topic' : 'topics'} inside
                                                        </p>
                                                    </div>

                                                    <div className="flex items-center gap-1.5 shrink-0">
                                                        <button
                                                            onClick={() => restoreChapter(chap.id)}
                                                            className="p-2 hover:bg-emerald-500/10 rounded-xl text-emerald-600 hover:text-emerald-500 transition-all font-semibold"
                                                            title="Restore chapter and its topics"
                                                        >
                                                            <RefreshCw className="size-3.5" />
                                                        </button>
                                                        <button
                                                            onClick={() => permanentlyDeleteChapter(chap.id)}
                                                            className="p-2 hover:bg-red-500/10 rounded-xl text-slate-400 hover:text-red-500 transition-all"
                                                            title="Delete permanently"
                                                        >
                                                            <Trash2 className="size-3.5" />
                                                        </button>
                                                    </div>
                                                </div>
                                            );
                                        })
                                    )
                                )}
                            </div>
                        </div>
                    </div>
                )}

                {/* 6. FLOATING UNDO TOPIC DELETION TOAST */}
                {undoLessonId && (() => {
                    const deletedLesson = trashLessons.find(l => l.id === undoLessonId);
                    if (!deletedLesson) return null;
                    return (
                        <div className="fixed bottom-6 right-6 z-50 bg-slate-950 text-white border border-slate-800 rounded-2xl py-3.5 px-4 shadow-xl flex items-center justify-between gap-4 animate-slideIn max-w-sm w-full select-none">
                            <div className="flex items-center gap-2.5 min-w-0 text-left">
                                <div className="size-6 rounded-lg bg-amber-500/15 border border-amber-500/20 flex items-center justify-center shrink-0">
                                    <Trash2 className="size-3.5 text-amber-500" />
                                </div>
                                <div className="min-w-0">
                                    <p className="text-[11px] font-extrabold text-slate-400 uppercase tracking-widest font-mono">Deleted Topic</p>
                                    <p className="text-xs font-semibold text-slate-200 truncate mt-0.5">&quot;{deletedLesson.title}&quot;</p>
                                </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                                <button 
                                    onClick={() => restoreLesson(undoLessonId)}
                                    className="px-3 py-1.5 bg-[#ecb613] hover:bg-amber-500 text-slate-950 font-extrabold rounded-lg text-[10px] tracking-wide uppercase transition-colors shrink-0 leading-none"
                                >
                                    Undo
                                </button>
                                <button 
                                    onClick={() => setUndoLessonId(null)}
                                    className="p-1 hover:bg-slate-850 rounded-lg text-slate-500 hover:text-white transition-colors"
                                >
                                    <X className="size-4" />
                                </button>
                            </div>
                        </div>
                    );
                })()}

                {/* 7. FLOATING UNDO CHAPTER DELETION TOAST */}
                {undoChapterId && (() => {
                    const deletedChap = trashChapters.find(c => c.id === undoChapterId);
                    if (!deletedChap) return null;
                    return (
                        <div className="fixed bottom-6 right-6 z-50 bg-slate-950 text-white border border-slate-800 rounded-2xl py-3.5 px-4 shadow-xl flex items-center justify-between gap-4 animate-slideIn max-w-sm w-full select-none">
                            <div className="flex items-center gap-2.5 min-w-0 text-left">
                                <div className="size-6 rounded-lg bg-amber-500/15 border border-amber-500/20 flex items-center justify-center shrink-0">
                                    <Trash2 className="size-3.5 text-amber-500" />
                                </div>
                                <div className="min-w-0">
                                    <p className="text-[11px] font-extrabold text-slate-400 uppercase tracking-widest font-mono">Deleted Chapter</p>
                                    <p className="text-xs font-semibold text-slate-200 truncate mt-0.5">&quot;{deletedChap.title}&quot;</p>
                                </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                                <button 
                                    onClick={() => restoreChapter(undoChapterId)}
                                    className="px-3 py-1.5 bg-[#ecb613] hover:bg-amber-500 text-slate-950 font-extrabold rounded-lg text-[10px] tracking-wide uppercase transition-colors shrink-0 leading-none"
                                >
                                    Undo
                                </button>
                                <button 
                                    onClick={() => setUndoChapterId(null)}
                                    className="p-1 hover:bg-slate-850 rounded-lg text-slate-500 hover:text-white transition-colors"
                                >
                                    <X className="size-4" />
                                </button>
                            </div>
                        </div>
                    );
                })()}



            </main>
        </div>
    );
}
