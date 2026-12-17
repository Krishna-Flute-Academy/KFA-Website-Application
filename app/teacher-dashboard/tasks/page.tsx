'use client';

import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { supabaseAuth } from '../../../src/lib/supabase-auth';
import { sortClassroomsChronologically } from '../../../src/lib/classroom-sort';
import { 
    Loader2, Plus, Inbox, ClipboardList, Library, CheckCircle2, 
    Search, Users, X
} from 'lucide-react';
import TeacherSidebar from '../../../src/components/TeacherSidebar';
import TeacherHeader from '../../../src/components/TeacherHeader';
import { sendClassroomNotification } from '../../../src/lib/notifications';

// Modular Tasks Components
import { 
    TaskSubmission, AssignmentBatch, TaskTemplateGroup, 
    Classroom, Student, TasksTab, TeacherProfile, formatDateForInput 
} from '../../../src/components/teacher-dashboard/tasks/types';
import TaskReviewQueue from '../../../src/components/teacher-dashboard/tasks/TaskReviewQueue';
import TaskAssignmentList from '../../../src/components/teacher-dashboard/tasks/TaskAssignmentList';
import TaskStudentAssignmentView from '../../../src/components/teacher-dashboard/tasks/TaskStudentAssignmentView';
import TaskTemplateLibrary from '../../../src/components/teacher-dashboard/tasks/TaskTemplateLibrary';
import TaskCompletedList from '../../../src/components/teacher-dashboard/tasks/TaskCompletedList';
import ReviewDrawer from '../../../src/components/teacher-dashboard/tasks/ReviewDrawer';
import MobileReviewScreen from '../../../src/components/teacher-dashboard/tasks/MobileReviewScreen';
import TaskCreateDialog from '../../../src/components/teacher-dashboard/tasks/TaskCreateDialog';
import { isDueDatePassed } from '../../../src/lib/assignment-service';
import { isStudentOperationallyActive } from '../../../src/lib/student-lifecycle';

export default function TaskReviewPage() {
    const router = useRouter();
    const [loading, setLoading] = useState(true);
    const [teacherProfile, setTeacherProfile] = useState<TeacherProfile | null>(null);
    const [submissions, setSubmissions] = useState<TaskSubmission[]>([]);
    
    // Top-level 4 views navigation
    const [activeTab, setActiveTab] = useState<TasksTab>('review');
    const [assignmentViewMode, setAssignmentViewMode] = useState<'by_assignment' | 'by_student'>('by_assignment');
    const [reviewSubTab, setReviewSubTab] = useState<'awaiting' | 'revision' | 'approved'>('awaiting');
    const [searchQuery, setSearchQuery] = useState('');
    const [isSaving, setIsSaving] = useState(false);
    const searchInputRef = useRef<HTMLInputElement | null>(null);

    // Keyboard shortcut: press '/' or Cmd/Ctrl+K to focus unified task search
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            const target = e.target as HTMLElement | null;
            const isTypingField = target && (
                target.tagName === 'INPUT' ||
                target.tagName === 'TEXTAREA' ||
                target.tagName === 'SELECT' ||
                target.isContentEditable
            );

            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
                e.preventDefault();
                searchInputRef.current?.focus();
            } else if (e.key === '/' && !isTypingField) {
                e.preventDefault();
                searchInputRef.current?.focus();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, []);

    const handleNavigateToRevisionQueue = (taskTitle?: string) => {
        setActiveTab('review');
        setReviewSubTab('revision');
        if (taskTitle) {
            setSearchQuery(taskTitle);
        }
    };

    // Review Modal / Drawer States
    const [selectedSub, setSelectedSub] = useState<TaskSubmission | null>(null);
    const [isDrawerOpen, setIsDrawerOpen] = useState(false);
    const [isMobileReviewOpen, setIsMobileReviewOpen] = useState(false);

    // Creation / Edit Dialog States
    const isPopup = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('popup') === 'true';
    const isCreate = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('create') === 'true';
    const [isCreateModalOpen, setIsCreateModalOpen] = useState(isPopup || isCreate);
    const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
    const [initialCreateData, setInitialCreateData] = useState<any>(null);

    // Shared data
    const [classrooms, setClassrooms] = useState<Classroom[]>([]);
    const [students, setStudents] = useState<Student[]>([]);
    const [previousTasks, setPreviousTasks] = useState<any[]>([]);
    const [inventoryCategories, setInventoryCategories] = useState<any[]>([]);
    const [inventoryModules, setInventoryModules] = useState<any[]>([]);
    const [inventoryChapters, setInventoryChapters] = useState<any[]>([]);
    const [inventoryLessons, setInventoryLessons] = useState<any[]>([]);

    // 1. Fetch submissions
    const fetchSubmissions = useCallback(async (userId: string, isAdmin: boolean = false) => {
        // Trigger automated task reminders in the background
        fetch('/api/notifications/check-task-reminders', { method: 'POST' }).catch(err => console.error('Error running task reminders:', err));

        try {
            // Step 1: Get classrooms
            let classroomQuery = supabaseAuth.from('classrooms').select('id, name');
            if (!isAdmin) {
                classroomQuery = classroomQuery.eq('teacher_id', userId);
            }
            const { data: classroomsData, error: classroomError } = await classroomQuery;

            if (classroomError) {
                console.error('Error fetching classrooms:', classroomError);
                return;
            }

            const classroomIds = (classroomsData || []).map(c => c.id);
            if (classroomIds.length === 0) {
                setSubmissions([]);
                return;
            }

            // Step 2 & 3: Enrollments & Assignments in parallel
            // Avoid stuffing large classroomIds lists into URL query strings (prevents 414 / empty PostgREST errors for admins)
            const CHUNK_SIZE = 40;
            const fetchEnrollments = async () => {
                if (isAdmin) {
                    return supabaseAuth
                        .from('classroom_students')
                        .select('classroom_id, student_id, users!student_id(name, profile_pic_url, teacher_id, status)');
                }
                if (classroomIds.length <= CHUNK_SIZE) {
                    return supabaseAuth
                        .from('classroom_students')
                        .select('classroom_id, student_id, users!student_id(name, profile_pic_url, teacher_id, status)')
                        .in('classroom_id', classroomIds);
                }
                const chunks: string[][] = [];
                for (let i = 0; i < classroomIds.length; i += CHUNK_SIZE) {
                    chunks.push(classroomIds.slice(i, i + CHUNK_SIZE));
                }
                const results = await Promise.all(
                    chunks.map(chunk =>
                        supabaseAuth
                            .from('classroom_students')
                            .select('classroom_id, student_id, users!student_id(name, profile_pic_url, teacher_id, status)')
                            .in('classroom_id', chunk)
                    )
                );
                const firstErr = results.find(r => r.error)?.error || null;
                const combined = results.flatMap(r => r.data || []);
                return { data: combined, error: firstErr };
            };

            const fetchDirectAssignments = async (includeStatus = true) => {
                const cols = includeStatus
                    ? 'id, title, description, created_at, due_date, target_type, classroom_id, status, inventory_ref_type, inventory_ref_id, inventory_ref_title, file_url, file_name, file_size'
                    : 'id, title, description, created_at, due_date, target_type, classroom_id, inventory_ref_type, inventory_ref_id, inventory_ref_title, file_url, file_name, file_size';

                if (isAdmin) {
                    return supabaseAuth.from('assignments').select(cols);
                }
                if (classroomIds.length <= CHUNK_SIZE) {
                    return supabaseAuth
                        .from('assignments')
                        .select(cols)
                        .or(`classroom_id.in.(${classroomIds.join(',')}),teacher_id.eq.${userId}`);
                }
                const chunks: string[][] = [];
                for (let i = 0; i < classroomIds.length; i += CHUNK_SIZE) {
                    chunks.push(classroomIds.slice(i, i + CHUNK_SIZE));
                }
                const results = await Promise.all([
                    ...chunks.map(chunk => supabaseAuth.from('assignments').select(cols).in('classroom_id', chunk)),
                    supabaseAuth.from('assignments').select(cols).eq('teacher_id', userId)
                ]);
                const firstErr = results.find(r => r.error)?.error || null;
                const seen = new Map<string, any>();
                results.forEach(r => (r.data || []).forEach((row: any) => seen.set(row.id, row)));
                return { data: Array.from(seen.values()), error: firstErr };
            };

            const [{ data: enrollments, error: enrollError }, res] = await Promise.all([
                fetchEnrollments(),
                fetchDirectAssignments(true)
            ]);

            if (enrollError) {
                const errMsg = enrollError.message || enrollError.details || enrollError.code || '';
                if (errMsg) {
                    console.warn('Warning fetching enrolled students:', errMsg);
                }
            }

            const classroomIdSet = new Set(classroomIds);
            const rawEnrollments = (enrollments || []).filter((e: any) => classroomIdSet.has(e.classroom_id));
            const filteredEnrollments = rawEnrollments
                .filter((e: any) => (isAdmin || e.users?.teacher_id === userId) && isStudentOperationallyActive(e.users?.status));
            const studentsList = filteredEnrollments;
            const studentUserIds = Array.from(new Set(studentsList.map((s: any) => s.student_id).filter(Boolean))) as string[];

            let assignmentsList: any[] = res.data || [];
            let assignmentsError = res.error;

            if (assignmentsError && (assignmentsError.code === '42703' || assignmentsError.message?.includes('status'))) {
                const fallbackRes = await fetchDirectAssignments(false);
                assignmentsList = fallbackRes.data || [];
                assignmentsError = fallbackRes.error;
            }

            if (assignmentsError) {
                console.warn('Warning fetching assignments:', assignmentsError.message || assignmentsError);
                return;
            }

            // Also check for any canonical assignments targeting our students (even if assigned under another primary classroom)
            if (studentUserIds.length > 0) {
                const { data: studentAsgRows } = await supabaseAuth
                    .from('assignment_students')
                    .select('assignment_id')
                    .in('student_id', studentUserIds);

                const existingIds = new Set(assignmentsList.map(a => a.id));
                const extraIds = Array.from(
                    new Set((studentAsgRows || []).map(r => r.assignment_id).filter(Boolean))
                ).filter(id => !existingIds.has(id));

                if (extraIds.length > 0) {
                    const { data: extraAsgs } = await supabaseAuth
                        .from('assignments')
                        .select('id, title, description, created_at, due_date, target_type, classroom_id, status, inventory_ref_type, inventory_ref_id, inventory_ref_title, file_url, file_name, file_size')
                        .in('id', extraIds);
                    if (extraAsgs && extraAsgs.length > 0) {
                        assignmentsList = [...assignmentsList, ...extraAsgs];
                    }
                }
            }

            // Deduplicate assignments by id
            const uniqueAsgMap = new Map<string, any>();
            assignmentsList.forEach(a => {
                if (a && a.id) uniqueAsgMap.set(a.id, a);
            });
            assignmentsList = Array.from(uniqueAsgMap.values());

            const assignmentIds = assignmentsList.map(a => a.id);
            if (assignmentIds.length === 0) {
                setSubmissions([]);
                return;
            }

            // Step 4: Fetch assignment_students
            let { data: assignmentStudents, error: asgStudentsError } = await supabaseAuth
                .from('assignment_students')
                .select(`
                    id,
                    status,
                    score,
                    proficiency_level,
                    feedback_text,
                    video_url,
                    submitted_at,
                    student_id,
                    assignment_id
                `)
                .in('assignment_id', assignmentIds);

            if (asgStudentsError && (asgStudentsError.code === '42703' || asgStudentsError.message?.includes('score'))) {
                const fallback = await supabaseAuth
                    .from('assignment_students')
                    .select('id, status, student_id, assignment_id')
                    .in('assignment_id', assignmentIds);
                assignmentStudents = fallback.data as any[];
            }

            // Fetch any missing users for assignment_students to avoid 'Unknown Student'
            const allStudentIdsInAsg = Array.from(new Set((assignmentStudents || []).map(r => r.student_id))).filter(Boolean);
            const directUsersMap = new Map<string, any>();
            if (allStudentIdsInAsg.length > 0) {
                const { data: directUsers } = await supabaseAuth
                    .from('users')
                    .select('id, name, profile_pic_url, status')
                    .in('id', allStudentIdsInAsg);
                (directUsers || []).forEach(u => directUsersMap.set(u.id, u));
            }

            // Step 5: Format submissions list
            const formatted: TaskSubmission[] = [];

            (assignmentsList || []).forEach(asg => {
                const isAutoCurriculum = asg.inventory_ref_type && asg.title === asg.inventory_ref_title;
                if (isAutoCurriculum) return;

                const associatedClassStudents = studentsList.filter(s => s.classroom_id === asg.classroom_id);
                const classInfo = (classroomsData || []).find(c => c.id === asg.classroom_id);
                const className = classInfo?.name || 'Unknown Class';
                const asgTargetType = asg.target_type || (asg.classroom_id ? 'classroom' : 'all');

                if ((asg as any).status === 'draft') {
                    formatted.push({
                        id: `draft-${asg.id}`,
                        student_id: 'draft',
                        student_name: 'No Students Assigned',
                        task_id: asg.id,
                        task_title: asg.title || 'Untitled Task',
                        task_description: asg.description || '',
                        status: 'draft',
                        submitted_at: asg.created_at || new Date().toISOString(),
                        classroom_id: asg.classroom_id,
                        classroom_name: className,
                        target_type: asgTargetType,
                        due_date: asg.due_date || null,
                        inventory_ref_type: asg.inventory_ref_type || null,
                        inventory_ref_id: asg.inventory_ref_id || null,
                        inventory_ref_title: asg.inventory_ref_title || null,
                        file_url: asg.file_url || '',
                        file_name: asg.file_name || '',
                        file_size: asg.file_size || null
                    });
                    return;
                }

                const mappingRows = (assignmentStudents || []).filter(row => row.assignment_id === asg.id);

                if (mappingRows.length > 0) {
                    mappingRows.forEach(row => {
                        const studentInfo = studentsList.find(s => s.student_id === row.student_id);
                        const directUser = directUsersMap.get(row.student_id);
                        const studentClassId = studentInfo?.classroom_id || asg.classroom_id;
                        const studentClassInfo = (classroomsData || []).find(c => c.id === studentClassId);
                        const studentClassName = studentClassInfo?.name || className;
                        const resolvedName = directUser?.name || (studentInfo?.users as any)?.name || 'Unknown Student';
                        const resolvedPic = directUser?.profile_pic_url || (studentInfo?.users as any)?.profile_pic_url || null;
                        const resolvedStatus = directUser?.status || (studentInfo?.users as any)?.status || 'active';

                        formatted.push({
                            id: row.id,
                            student_id: row.student_id,
                            student_name: resolvedName,
                            student_profile_pic_url: resolvedPic,
                            student_status: resolvedStatus,
                            target_type: asgTargetType,
                            task_id: asg.id,
                            task_title: asg.title || 'Untitled Task',
                            task_description: asg.description || '',
                            status: row.status || 'pending',
                            submitted_at: row.submitted_at || asg.created_at || new Date().toISOString(),
                            video_url: row.video_url || '',
                            feedback_text: row.feedback_text || '',
                            score: row.score !== undefined ? row.score : undefined,
                            proficiency_level: row.proficiency_level || '',
                            classroom_id: studentClassId,
                            classroom_name: studentClassName,
                            file_url: asg.file_url || '',
                            file_name: asg.file_name || '',
                            file_size: asg.file_size || null,
                            due_date: asg.due_date || null,
                            inventory_ref_type: asg.inventory_ref_type || null,
                            inventory_ref_id: asg.inventory_ref_id || null,
                            inventory_ref_title: asg.inventory_ref_title || null
                        });
                    });
                } else if (asg.target_type === 'individual') {
                    formatted.push({
                        id: `no-students-${asg.id}`,
                        student_id: 'no-students',
                        student_name: 'No Students Assigned',
                        task_id: asg.id,
                        task_title: asg.title || 'Untitled Task',
                        task_description: asg.description || '',
                        status: 'pending',
                        submitted_at: asg.created_at || new Date().toISOString(),
                        classroom_id: asg.classroom_id,
                        classroom_name: className,
                        target_type: 'individual',
                        due_date: asg.due_date || null,
                        file_url: asg.file_url || '',
                        file_name: asg.file_name || '',
                        file_size: asg.file_size || null,
                        inventory_ref_type: asg.inventory_ref_type || null,
                        inventory_ref_id: asg.inventory_ref_id || null,
                        inventory_ref_title: asg.inventory_ref_title || null
                    });
                } else {
                    // Everyone in classroom
                    if (associatedClassStudents.length === 0) {
                        formatted.push({
                            id: `no-students-${asg.id}`,
                            student_id: 'no-students',
                            student_name: 'No Students Assigned',
                            task_id: asg.id,
                            task_title: asg.title || 'Untitled Task',
                            task_description: asg.description || '',
                            status: 'pending',
                            submitted_at: asg.created_at || new Date().toISOString(),
                            classroom_id: asg.classroom_id,
                            classroom_name: className,
                            target_type: asgTargetType,
                            file_url: asg.file_url || '',
                            file_name: asg.file_name || '',
                            file_size: asg.file_size || null,
                            due_date: asg.due_date || null,
                            inventory_ref_type: asg.inventory_ref_type || null,
                            inventory_ref_id: asg.inventory_ref_id || null,
                            inventory_ref_title: asg.inventory_ref_title || null
                        });
                    } else {
                        associatedClassStudents.forEach(studentInfo => {
                            const existingRow = (assignmentStudents || []).find(row => row.assignment_id === asg.id && row.student_id === studentInfo.student_id);
                            const directUser = directUsersMap.get(studentInfo.student_id);
                            const resolvedName = (studentInfo.users as any)?.name || directUser?.name || 'Unknown Student';
                            const resolvedPic = (studentInfo.users as any)?.profile_pic_url || directUser?.profile_pic_url || null;
                            const resolvedStatus = (studentInfo.users as any)?.status || directUser?.status || 'active';

                            formatted.push({
                                id: existingRow?.id || `temp-impl-${asg.id}-${studentInfo.student_id}`,
                                student_id: studentInfo.student_id,
                                student_name: resolvedName,
                                student_profile_pic_url: resolvedPic,
                                student_status: resolvedStatus,
                                target_type: asgTargetType,
                                task_id: asg.id,
                                task_title: asg.title || 'Untitled Task',
                                task_description: asg.description || '',
                                status: existingRow?.status || 'pending',
                                submitted_at: existingRow?.submitted_at || asg.created_at || new Date().toISOString(),
                                video_url: existingRow?.video_url || '',
                                feedback_text: existingRow?.feedback_text || '',
                                score: existingRow?.score !== undefined ? existingRow?.score : undefined,
                                proficiency_level: existingRow?.proficiency_level || '',
                                classroom_id: asg.classroom_id,
                                classroom_name: className,
                                file_url: asg.file_url || '',
                                file_name: asg.file_name || '',
                                file_size: asg.file_size || null,
                                due_date: asg.due_date || null,
                                inventory_ref_type: asg.inventory_ref_type || null,
                                inventory_ref_id: asg.inventory_ref_id || null,
                                inventory_ref_title: asg.inventory_ref_title || null
                            });
                        });
                    }
                }
            });

            // Sort by submitted_at desc
            formatted.sort((a, b) => new Date(b.submitted_at).getTime() - new Date(a.submitted_at).getTime());
            setSubmissions(formatted);

        } catch (err) {
            console.error('CRITICAL ERROR in fetchSubmissions:', err);
        }
    }, []);

    // 2. Load Creation Data
    const loadCreationData = async (teacherId: string, isAdmin: boolean = false) => {
        try {
            const userIsAdmin = isAdmin || teacherProfile?.role === 'admin';

            let classroomQuery = supabaseAuth.from('classrooms').select('id, name, teacher_id');
            if (!userIsAdmin) {
                classroomQuery = classroomQuery.eq('teacher_id', teacherId);
            }
            const { data: classes } = await classroomQuery;
            if (classes) setClassrooms(sortClassroomsChronologically(classes));

            let prevTasksQuery = supabaseAuth
                .from('assignments')
                .select('id, title, description, due_date, classroom_id, target_type, status, inventory_ref_type, inventory_ref_id, inventory_ref_title, file_url, file_name, file_size');
            if (!userIsAdmin) {
                prevTasksQuery = prevTasksQuery.eq('teacher_id', teacherId);
            }
            const { data: prevTasks } = await prevTasksQuery;
            if (prevTasks) {
                const manual = prevTasks.filter((t: any) => !(t.inventory_ref_type && t.title === t.inventory_ref_title));
                setPreviousTasks(manual);
            }

            const [catRes, modRes, chapRes, lesRes] = await Promise.all([
                supabaseAuth.from('course_categories').select('*').order('category_order', { ascending: true }),
                supabaseAuth.from('course_modules').select('*').order('module_number', { ascending: true }),
                supabaseAuth.from('course_chapters').select('*').order('chapter_number', { ascending: true }),
                supabaseAuth.from('course_lessons').select('id, chapter_id, lesson_number, title, description, material_type, material_url, file_name, bullet_points').order('lesson_number', { ascending: true })
            ]);

            if (catRes.data) setInventoryCategories(catRes.data);
            if (modRes.data) setInventoryModules(modRes.data);
            if (chapRes.data) setInventoryChapters(chapRes.data);
            if (lesRes.data) setInventoryLessons(lesRes.data);

            // Fetch students
            let studentIds: string[] = [];
            const studentClassMap: Record<string, string[]> = {};

            if (classes && classes.length > 0) {
                const classIds = classes.map((c: any) => c.id);
                const [enrollmentsRes, overridesRes] = await Promise.all([
                    supabaseAuth.from('classroom_students').select('student_id, classroom_id').in('classroom_id', classIds),
                    supabaseAuth.from('session_student_overrides').select('student_id, target_classroom_id').in('target_classroom_id', classIds)
                ]);

                const enrollments = enrollmentsRes.data || [];
                const overrides = overridesRes.data || [];

                enrollments.forEach((e: any) => {
                    if (!studentClassMap[e.student_id]) studentClassMap[e.student_id] = [];
                    if (!studentClassMap[e.student_id].includes(e.classroom_id)) studentClassMap[e.student_id].push(e.classroom_id);
                });

                // Note: session_student_overrides are for temporary single-session guest attendance / makeups.
                // They must NOT grant permanent classroom assignments to the guest student.
                studentIds = [...new Set([...enrollments.map((e: any) => e.student_id), ...overrides.map((o: any) => o.student_id)])];
            }

            let studentsUserQuery = supabaseAuth
                .from('users')
                .select('id, name, profile_pic_url, status')
                .or('role.eq.student,role.eq.pending,role.eq.mentor');

            if (!userIsAdmin) {
                studentsUserQuery = studentsUserQuery.eq('teacher_id', teacherId);
            }

            const { data: directStudents } = await studentsUserQuery;
            if (directStudents) {
                directStudents.forEach(item => {
                    if (!studentIds.includes(item.id)) studentIds.push(item.id);
                });
            }

            if (studentIds.length > 0) {
                const { data: usersData } = await supabaseAuth
                    .from('users')
                    .select('id, name, profile_pic_url, teacher_id, status')
                    .in('id', studentIds);

                const classMap: Record<string, string> = {};
                (classes || []).forEach((c: any) => { classMap[c.id] = c.name; });

                if (usersData) {
                    const operationalUsers = usersData.filter((item: any) => isStudentOperationallyActive(item.status));
                    const formattedStudents = operationalUsers.map((item: any) => {
                        const cids = studentClassMap[item.id] || [];
                        const cnames = cids.map(cid => classMap[cid]).filter(Boolean);
                        return {
                            id: item.id,
                            name: item.name || 'Unknown Student',
                            profile_pic_url: item.profile_pic_url || null,
                            status: item.status || 'active',
                            selected: false,
                            classroom_ids: cids,
                            classroom_names: cnames
                        };
                    });
                    setStudents(formattedStudents);
                }
            }
        } catch (err) {
            console.error('Error loading creation details:', err);
        }
    };

    // SWR Cache
    useEffect(() => {
        if (submissions.length === 0) return;
        const timer = setTimeout(() => {
            try {
                localStorage.setItem('kfa_tasks_cache', JSON.stringify({ submissions, teacherProfile }));
            } catch (e) { console.error('Tasks cache save error:', e); }
        }, 300);
        return () => clearTimeout(timer);
    }, [submissions, teacherProfile]);

    // Initial auth & setup
    useEffect(() => {
        let hasCachedData = false;
        try {
            const cached = localStorage.getItem('kfa_tasks_cache');
            if (cached) {
                const data = JSON.parse(cached);
                if (data.submissions) setSubmissions(data.submissions);
                if (data.teacherProfile) setTeacherProfile(data.teacherProfile);
                setLoading(false);
                hasCachedData = true;
            }
        } catch (e) { console.error('Tasks cache load error:', e); }

        const checkAuth = async () => {
            if (!hasCachedData) setLoading(true);
            const { data: { session } } = await supabaseAuth.auth.getSession();
            if (!session) {
                router.push('/login?type=teacher');
                return;
            }

            // Clear unread task notifications
            supabaseAuth
                .from('notifications')
                .update({ is_read: true })
                .eq('user_id', session.user.id)
                .eq('type', 'tasks')
                .eq('is_read', false);

            const { data: profile } = await supabaseAuth
                .from('users')
                .select('id, name, email, phone, role, profile_pic_url')
                .eq('id', session.user.id)
                .single();

            if (profile?.role !== 'teacher' && profile?.role !== 'admin') {
                router.push('/');
                return;
            }

            const isAdmin = profile.role === 'admin';
            setTeacherProfile({ id: profile.id, name: profile.name, email: profile.email, phone: profile.phone, role: profile.role, profile_pic_url: profile.profile_pic_url });
            await fetchSubmissions(session.user.id, isAdmin);
            await loadCreationData(session.user.id, isAdmin);
            setLoading(false);
        };

        checkAuth();
    }, [router, fetchSubmissions]);

    // Build Batches for Assignments View
    const assignmentBatches = useMemo(() => {
        const batchMap: Record<string, AssignmentBatch> = {};

        submissions.forEach(sub => {
            const assignmentId = sub.task_id;
            if (!assignmentId) return;

            if (!batchMap[assignmentId]) {
                const resolvedTargetType = sub.target_type || (sub.classroom_name?.toLowerCase().includes('all') ? 'all' : 'individual');
                batchMap[assignmentId] = {
                    assignmentId,
                    taskTitle: sub.task_title || 'Untitled Task',
                    taskDescription: sub.task_description,
                    classroomName: sub.classroom_name || 'Individual',
                    classroomId: sub.classroom_id,
                    targetType: resolvedTargetType,
                    dueDate: sub.due_date,
                    createdAt: sub.submitted_at,
                    isDraft: sub.status === 'draft',
                    inventoryRefType: sub.inventory_ref_type,
                    inventoryRefId: sub.inventory_ref_id,
                    inventoryRefTitle: sub.inventory_ref_title,
                    fileUrl: sub.file_url,
                    fileName: sub.file_name,
                    fileSize: sub.file_size,
                    submissions: [],
                    recipients: [],
                    totalCount: 0,
                    submittedCount: 0,
                    reviewedCount: 0,
                    approvedCount: 0,
                    pendingCount: 0
                };
            }

            const batch = batchMap[assignmentId];
            batch.submissions.push(sub);

            if (sub.student_id !== 'draft' && sub.student_id !== 'no-students') {
                batch.totalCount++;
                if (sub.status === 'submitted') batch.submittedCount++;
                else if (sub.status === 'reviewed') batch.reviewedCount++;
                else if (sub.status === 'approved') batch.approvedCount++;
                else if (sub.status === 'pending') batch.pendingCount++;

                if (!batch.recipients) batch.recipients = [];
                if (!batch.recipients.some(r => r.id === sub.student_id)) {
                    batch.recipients.push({
                        id: sub.student_id,
                        name: sub.student_name,
                        profile_pic_url: sub.student_profile_pic_url,
                        status: sub.student_status,
                        submission_status: sub.status,
                        is_past_due: sub.status === 'pending' && isDueDatePassed(sub.due_date)
                    });
                }
            }
        });

        return Object.values(batchMap).map(batch => {
            const classNames = Array.from(new Set(batch.submissions.map(s => s.classroom_name).filter(Boolean)));
            if (classNames.length > 1) {
                return {
                    ...batch,
                    classroomName: classNames.length <= 2 ? classNames.join(', ') : `${classNames.length} Classrooms`
                };
            }
            return batch;
        });
    }, [submissions]);

    // Build Template Groups for Templates View
    const templateGroups = useMemo(() => {
        const templateMap: Record<string, TaskTemplateGroup> = {};

        assignmentBatches.forEach(batch => {
            const titleKey = (batch.taskTitle || 'Untitled').toLowerCase().trim();
            const refKey = batch.inventoryRefId ? `_${batch.inventoryRefId}` : '';
            const templateKey = `${titleKey}${refKey}`;

            if (!templateMap[templateKey]) {
                templateMap[templateKey] = {
                    templateKey,
                    taskTitle: batch.taskTitle,
                    taskDescription: batch.taskDescription,
                    inventoryRefType: batch.inventoryRefType,
                    inventoryRefId: batch.inventoryRefId,
                    inventoryRefTitle: batch.inventoryRefTitle,
                    fileUrl: batch.fileUrl,
                    fileName: batch.fileName,
                    fileSize: batch.fileSize,
                    batches: [],
                    totalStudents: 0,
                    submittedCount: 0,
                    reviewedCount: 0,
                    approvedCount: 0,
                    pendingCount: 0,
                    isDraftOnly: true
                };
            }

            const tmpl = templateMap[templateKey];
            tmpl.batches.push(batch);
            if (!batch.isDraft) tmpl.isDraftOnly = false;
            tmpl.totalStudents += batch.totalCount;
            tmpl.submittedCount += batch.submittedCount;
            tmpl.reviewedCount += batch.reviewedCount;
            tmpl.approvedCount += batch.approvedCount;
            tmpl.pendingCount += batch.pendingCount;
        });

        return Object.values(templateMap);
    }, [assignmentBatches]);

    // Awaiting Review queue for navigation
    const awaitingQueue = useMemo(() => {
        return submissions.filter(s => s.status === 'submitted' && s.student_id !== 'draft' && s.student_id !== 'no-students');
    }, [submissions]);

    const currentReviewIndex = useMemo(() => {
        if (!selectedSub) return -1;
        return awaitingQueue.findIndex(s => s.id === selectedSub.id);
    }, [awaitingQueue, selectedSub]);

    const nextSubmissionInQueue = useMemo(() => {
        if (currentReviewIndex === -1) return null;
        if (currentReviewIndex < awaitingQueue.length - 1) {
            return awaitingQueue[currentReviewIndex + 1];
        }
        return null;
    }, [awaitingQueue, currentReviewIndex]);

    // Review trigger handlers (responsive: Drawer on desktop, Screen on mobile)
    const handleOpenReview = (sub: TaskSubmission) => {
        setSelectedSub(sub);
        if (typeof window !== 'undefined' && window.innerWidth < 768) {
            setIsMobileReviewOpen(true);
            setIsDrawerOpen(false);
        } else {
            setIsDrawerOpen(true);
            setIsMobileReviewOpen(false);
        }
    };

    const handleCloseReview = () => {
        setSelectedSub(null);
        setIsDrawerOpen(false);
        setIsMobileReviewOpen(false);
    };

    const handleSelectNextSubmission = () => {
        if (nextSubmissionInQueue) {
            setSelectedSub(nextSubmissionInQueue);
        } else {
            handleCloseReview();
        }
    };

    const handleSelectPreviousSubmission = () => {
        if (currentReviewIndex > 0) {
            setSelectedSub(awaitingQueue[currentReviewIndex - 1]);
        }
    };

    // Save Review Mutation
    const handleSaveReview = async (sub: TaskSubmission, updates: {
        status: 'reviewed' | 'approved';
        score?: number | null;
        proficiency_level?: string;
        feedback_text?: string;
    }): Promise<boolean> => {
        setIsSaving(true);
        try {
            const isTemp = sub.id.startsWith('temp-impl-');
            const newStatus = updates.status;
            const updatePayload = {
                status: newStatus,
                score: updates.score === undefined ? null : updates.score,
                proficiency_level: updates.proficiency_level || null,
                feedback_text: updates.feedback_text || null,
                submitted_at: new Date().toISOString()
            };

            let dbError;
            if (isTemp) {
                const { data: newRow, error: insertError } = await supabaseAuth
                    .from('assignment_students')
                    .insert({
                        assignment_id: sub.task_id,
                        student_id: sub.student_id,
                        ...updatePayload
                    })
                    .select()
                    .single();
                dbError = insertError;
                if (!insertError && newRow) {
                    sub.id = newRow.id;
                }
            } else {
                const { error: updateError } = await supabaseAuth
                    .from('assignment_students')
                    .update(updatePayload)
                    .eq('id', sub.id);
                dbError = updateError;
            }

            if (dbError) {
                console.warn('Fallback saving review...', dbError);
                if (isTemp) {
                    await supabaseAuth.from('assignment_students').insert({
                        assignment_id: sub.task_id,
                        student_id: sub.student_id,
                        status: newStatus
                    });
                } else {
                    await supabaseAuth.from('assignment_students').update({ status: newStatus }).eq('id', sub.id);
                }
            }

            // Update local state
            const updatedSubmissions = submissions.map(s => 
                s.student_id === sub.student_id && s.task_id === sub.task_id 
                    ? { ...s, ...updatePayload, id: sub.id, status: newStatus } 
                    : s
            );
            setSubmissions(updatedSubmissions);

            // Send student notification
            try {
                const { data: { session } } = await supabaseAuth.auth.getSession();
                const teacherId = session?.user?.id || '';
                await sendClassroomNotification({
                    teacherId,
                    recipients: [{ id: sub.student_id, name: sub.student_name, type: 'student' }],
                    title: newStatus === 'approved' ? `✅ Task Approved: ${sub.task_title}` : `📝 Task Reviewed: ${sub.task_title}`,
                    message: newStatus === 'approved' 
                        ? `Your submission for "${sub.task_title}" has been approved!${updates.score ? ` Score: ${updates.score}/10.` : ''}`
                        : `Your submission for "${sub.task_title}" has been reviewed and needs revision.${updates.feedback_text ? ` Feedback: "${updates.feedback_text}"` : ''}`,
                    studentIds: [sub.student_id]
                });
            } catch (notifErr) {
                console.error('Failed to send notification for task review:', notifErr);
            }

            return true;
        } catch (err: any) {
            console.error('Error saving review:', err);
            alert(`Failed to save review: ${err.message || 'Unknown error'}`);
            return false;
        } finally {
            setIsSaving(false);
        }
    };

    // Quick due date update
    const handleQuickUpdateDueDate = async (taskId: string, newDueDate: string) => {
        try {
            const { error } = await supabaseAuth
                .from('assignments')
                .update({ due_date: newDueDate || null })
                .eq('id', taskId);

            if (error) throw error;

            setSubmissions(prev => prev.map(s => s.task_id === taskId ? { ...s, due_date: newDueDate || null } : s));
        } catch (err) {
            console.error('Error updating due date:', err);
            alert('Could not update due date.');
        }
    };

    // Delete single assignment batch
    const handleDeleteAssignment = async (assignmentId: string) => {
        if (!confirm('Are you sure you want to delete this task assignment and all student mappings?')) return;
        setIsSaving(true);
        try {
            await supabaseAuth.from('assignment_students').delete().eq('assignment_id', assignmentId);
            const { error } = await supabaseAuth.from('assignments').delete().eq('id', assignmentId);
            if (error) throw error;

            setSubmissions(prev => prev.filter(s => s.task_id !== assignmentId));
            setPreviousTasks(prev => prev.filter(t => t.id !== assignmentId));
            alert('Task assignment deleted successfully.');
        } catch (err: any) {
            console.error('Error deleting assignment:', err);
            alert(`Failed to delete assignment: ${err.message || 'Unknown error'}`);
        } finally {
            setIsSaving(false);
        }
    };

    // Delete template (deletes all batches under that template)
    const handleDeleteTemplate = async (template: TaskTemplateGroup) => {
        if (!confirm(`Are you sure you want to delete template "${template.taskTitle}" and its ${template.batches.length} assignments?`)) return;
        setIsSaving(true);
        try {
            const taskIds = template.batches.map(b => b.assignmentId);
            await supabaseAuth.from('assignment_students').delete().in('assignment_id', taskIds);
            await supabaseAuth.from('assignments').delete().in('id', taskIds);

            setSubmissions(prev => prev.filter(s => !taskIds.includes(s.task_id)));
            setPreviousTasks(prev => prev.filter(t => !taskIds.includes(t.id)));
            alert('Task template deleted successfully.');
        } catch (err: any) {
            console.error('Error deleting template:', err);
            alert(`Failed to delete template: ${err.message || 'Unknown error'}`);
        } finally {
            setIsSaving(false);
        }
    };

    // Edit Assignment Trigger
    const handleEditAssignment = async (assignmentId: string) => {
        const batch = assignmentBatches.find(b => b.assignmentId === assignmentId);
        if (!batch) return;

        setEditingTaskId(assignmentId);

        // Fetch attachments from assignment_attachments if present
        let loadedAttachments: any[] = [];
        try {
            const { data: atts } = await supabaseAuth
                .from('assignment_attachments')
                .select('*')
                .eq('assignment_id', assignmentId)
                .order('created_at', { ascending: true });
            if (atts && atts.length > 0) {
                loadedAttachments = atts;
            }
        } catch (e) {
            console.warn('[handleEditAssignment] assignment_attachments fetch:', e);
        }

        // Synthesize attachments if legacy fields exist and no assignment_attachments
        if (loadedAttachments.length === 0) {
            if (batch.inventoryRefId) {
                loadedAttachments.push({
                    id: `legacy-inv-${batch.assignmentId}`,
                    title: batch.inventoryRefTitle || 'Curriculum Lesson',
                    attachment_type: 'inventory',
                    inventory_ref_id: batch.inventoryRefId,
                    inventory_ref_title: batch.inventoryRefTitle,
                    inventory_ref_type: batch.inventoryRefType || 'lesson'
                });
            }
            if (batch.fileUrl) {
                loadedAttachments.push({
                    id: `legacy-file-${batch.assignmentId}`,
                    title: batch.fileName || 'Attached Material',
                    file_url: batch.fileUrl,
                    file_name: batch.fileName,
                    file_size: batch.fileSize,
                    attachment_type: (batch.fileUrl.includes('.webm') || batch.fileUrl.includes('.mp3') || batch.fileUrl.includes('.wav') || batch.fileUrl.includes('.m4a') || batch.fileUrl.includes('.ogg') || (batch.fileName && batch.fileName.toLowerCase().includes('voice'))) ? 'audio' : 'document'
                });
            }
        }

        const validStudentIds = batch.submissions
            .filter(s => s.student_id !== 'draft' && s.student_id !== 'no-students')
            .map(s => s.student_id);

        const batchClassroomIds = Array.from(
            new Set(batch.submissions.map(s => s.classroom_id).filter(Boolean))
        ) as string[];

        const mappedTargetMode = batch.targetType === 'all' 
            ? 'all_students' 
            : (batch.targetType === 'classroom' ? 'classes' : 'selected_students');

        setInitialCreateData({
            title: batch.taskTitle,
            description: batch.taskDescription,
            dueDate: formatDateForInput(batch.dueDate),
            fileUrl: batch.fileUrl,
            fileName: batch.fileName,
            fileSize: batch.fileSize,
            inventoryRefId: batch.inventoryRefId,
            inventoryRefTitle: batch.inventoryRefTitle,
            classroomId: batch.classroomId,
            targetMode: mappedTargetMode,
            selectedClassroomIds: batchClassroomIds.length > 0 ? batchClassroomIds : (batch.classroomId ? [batch.classroomId] : []),
            classRecipientMode: 'all_in_classes',
            selectedStudentIds: validStudentIds,
            attachments: loadedAttachments
        });
        setIsCreateModalOpen(true);
    };

    // Auto-open edit modal if ?edit=[assignmentId] is in URL
    useEffect(() => {
        if (typeof window === 'undefined') return;
        const params = new URLSearchParams(window.location.search);
        const editId = params.get('edit');
        if (editId && assignmentBatches.length > 0 && !isCreateModalOpen && !editingTaskId) {
            handleEditAssignment(editId);
        }
    }, [assignmentBatches, isCreateModalOpen, editingTaskId]);

    // Assign again from template
    const handleAssignFromTemplate = (template: TaskTemplateGroup) => {
        setEditingTaskId(null);
        setInitialCreateData({
            title: template.taskTitle,
            description: template.taskDescription,
            dueDate: '',
            fileUrl: template.fileUrl,
            fileName: template.fileName,
            fileSize: template.fileSize,
            inventoryRefId: template.inventoryRefId,
            inventoryRefTitle: template.inventoryRefTitle,
            targetMode: 'classes',
            selectedClassroomIds: classrooms.length > 0 ? [classrooms[0].id] : [],
            classRecipientMode: 'all_in_classes',
            selectedStudentIds: [],
            attachments: []
        });
        setIsCreateModalOpen(true);
    };

    // Save or Assign Task Mutation from Create Dialog
    const handleSaveTaskDialog = async (data: {
        title: string;
        description: string;
        dueDate: string;
        targetMode: 'all_students' | 'classes' | 'selected_students';
        selectedClassroomIds: string[];
        classRecipientMode: 'all_in_classes' | 'selective_in_classes';
        selectedStudentIds: string[];
        attachments: any[];
        fileUrl: string;
        fileName: string;
        fileSize: number | null;
        inventoryRefId: string | null;
        inventoryRefTitle: string | null;
        selectedClassroomId: string;
        isDraft: boolean;
    }) => {
        const { data: { session } } = await supabaseAuth.auth.getSession();
        if (!session) return;

        setIsSaving(true);
        try {
            const primaryClassId = (data.selectedClassroomIds && data.selectedClassroomIds.length > 0)
                ? data.selectedClassroomIds[0]
                : (data.selectedClassroomId || classrooms[0]?.id);
            const classObj = classrooms.find(c => c.id === primaryClassId);
            const teacherId = classObj?.teacher_id || session.user.id;

            const targetType = data.targetMode === 'all_students'
                ? 'all'
                : (data.targetMode === 'classes' && data.classRecipientMode === 'all_in_classes' ? 'classroom' : 'individual');

            if (editingTaskId) {
                // Update existing assignment
                const updateData: any = {
                    title: data.title,
                    description: data.description,
                    due_date: data.dueDate || null,
                    classroom_id: primaryClassId,
                    teacher_id: teacherId,
                    target_type: targetType,
                    status: data.isDraft ? 'draft' : 'active',
                    file_url: data.fileUrl || null,
                    file_name: data.fileName || null,
                    file_size: data.fileSize || null,
                    inventory_ref_id: data.inventoryRefId || null,
                    inventory_ref_title: data.inventoryRefTitle || null,
                    inventory_ref_type: data.inventoryRefId ? 'lesson' : null
                };

                const { error: updateError } = await supabaseAuth.from('assignments').update(updateData).eq('id', editingTaskId);
                if (updateError) throw updateError;

                // Sync assignment_attachments
                if (data.attachments) {
                    await supabaseAuth.from('assignment_attachments').delete().eq('assignment_id', editingTaskId);
                    if (data.attachments.length > 0) {
                        const rows = data.attachments.map(att => ({
                            assignment_id: editingTaskId,
                            attachment_type: att.attachment_type,
                            title: att.title,
                            file_url: att.file_url || null,
                            file_name: att.file_name || null,
                            file_size: typeof att.file_size === 'number' ? att.file_size : null,
                            duration_seconds: att.duration_seconds || null,
                            inventory_ref_type: att.inventory_ref_type || null,
                            inventory_ref_id: att.inventory_ref_id || null
                        }));
                        const { error: attErr } = await supabaseAuth.from('assignment_attachments').insert(rows);
                        if (attErr) console.warn('[assignment_attachments] insert warning:', attErr.message);
                    }
                }

                // Sync student mappings safely
                if (!data.isDraft) {
                    const { data: currentMappings } = await supabaseAuth
                        .from('assignment_students')
                        .select('id, student_id, status, video_url, feedback_text')
                        .eq('assignment_id', editingTaskId);

                    const existingMap = new Map((currentMappings || []).map(m => [m.student_id, m]));
                    const existingStudentIds = new Set(existingMap.keys());
                    const targetStudentIds = new Set(data.selectedStudentIds);

                    // Remove non-submitted records for deselected students
                    const toRemove: string[] = [];
                    for (const studentId of existingStudentIds) {
                        if (!targetStudentIds.has(studentId)) {
                            const rec = existingMap.get(studentId);
                            const hasWork = rec && (rec.status !== 'pending' || rec.video_url || rec.feedback_text);
                            if (!hasWork) toRemove.push(studentId);
                        }
                    }

                    if (toRemove.length > 0) {
                        await supabaseAuth.from('assignment_students').delete().eq('assignment_id', editingTaskId).in('student_id', toRemove);
                    }

                    // Add new students
                    const toAdd = data.selectedStudentIds.filter(id => !existingStudentIds.has(id));
                    if (toAdd.length > 0) {
                        await supabaseAuth.from('assignment_students').insert(
                            toAdd.map(sid => ({ assignment_id: editingTaskId, student_id: sid, status: 'pending' }))
                        );
                    }
                }
            } else {
                // Determine primary classroom for the canonical assignment record:
                // (assignments.classroom_id is NOT NULL in database schema)
                let primaryClassId = data.selectedClassroomId || '';
                if (!primaryClassId && data.selectedClassroomIds && data.selectedClassroomIds.length > 0) {
                    primaryClassId = data.selectedClassroomIds[0];
                }
                if (!primaryClassId && data.selectedStudentIds.length > 0) {
                    for (const sid of data.selectedStudentIds) {
                        const st = students.find(s => s.id === sid);
                        if (st?.classroom_ids && st.classroom_ids.length > 0) {
                            primaryClassId = st.classroom_ids[0];
                            break;
                        }
                    }
                }
                if (!primaryClassId) {
                    primaryClassId = classrooms[0]?.id || '';
                }

                // Determine student recipient list across all selected targets
                let recipientStudentIds: string[] = [];
                if (data.selectedStudentIds && data.selectedStudentIds.length > 0) {
                    recipientStudentIds = Array.from(new Set(data.selectedStudentIds));
                } else if (data.targetMode === 'classes' && data.classRecipientMode === 'all_in_classes') {
                    const targetCids = new Set(data.selectedClassroomIds?.length ? data.selectedClassroomIds : [primaryClassId]);
                    recipientStudentIds = students
                        .filter(s => s.classroom_ids?.some(cid => targetCids.has(cid)))
                        .map(s => s.id);
                } else if (data.targetMode === 'all_students') {
                    recipientStudentIds = students.map(s => s.id);
                }

                const insertData = {
                    classroom_id: primaryClassId,
                    teacher_id: session.user.id,
                    title: data.title.trim(),
                    description: data.description.trim() || null,
                    due_date: data.dueDate || null,
                    target_type: targetType,
                    status: data.isDraft ? 'draft' : 'active',
                    file_url: data.fileUrl || null,
                    file_name: data.fileName || null,
                    file_size: data.fileSize || null,
                    inventory_ref_id: data.inventoryRefId || null,
                    inventory_ref_title: data.inventoryRefTitle || null,
                    inventory_ref_type: data.inventoryRefId ? 'lesson' : null,
                    created_at: new Date().toISOString()
                };

                const { data: newAsg, error: newAsgError } = await supabaseAuth.from('assignments').insert(insertData).select().single();
                if (newAsgError) throw newAsgError;

                // Insert assignment_attachments once for canonical assignment
                if (newAsg && data.attachments && data.attachments.length > 0) {
                    const rows = data.attachments.map(att => ({
                        assignment_id: newAsg.id,
                        attachment_type: att.attachment_type,
                        title: att.title,
                        file_url: att.file_url || null,
                        file_name: att.file_name || null,
                        file_size: typeof att.file_size === 'number' ? att.file_size : null,
                        duration_seconds: att.duration_seconds || null,
                        inventory_ref_type: att.inventory_ref_type || null,
                        inventory_ref_id: att.inventory_ref_id || null
                    }));
                    const { error: attErr } = await supabaseAuth.from('assignment_attachments').insert(rows);
                    if (attErr) console.warn('[assignment_attachments] insert warning:', attErr.message);
                }

                // Insert recipient student mappings into assignment_students
                if (!data.isDraft && recipientStudentIds.length > 0 && newAsg) {
                    const studentRows = recipientStudentIds.map(sid => ({
                        assignment_id: newAsg.id,
                        student_id: sid,
                        status: 'pending'
                    }));
                    const { error: stuErr } = await supabaseAuth.from('assignment_students').insert(studentRows);
                    if (stuErr) console.warn('[assignment_students] insert warning:', stuErr.message);
                }
            }

            setIsCreateModalOpen(false);
            setEditingTaskId(null);
            setInitialCreateData(null);

            const isAdmin = teacherProfile?.role === 'admin';
            await fetchSubmissions(session.user.id, isAdmin);
            await loadCreationData(session.user.id, isAdmin);

            if (isPopup) {
                window.parent.postMessage('kfa_popup_success', '*');
            }
            alert(editingTaskId ? 'Task changes saved successfully!' : 'Task assigned successfully!');
        } catch (err: any) {
            console.error('Error saving task:', err);
            alert(`Failed to save task: ${err.message || 'Unknown error'}`);
        } finally {
            setIsSaving(false);
        }
    };

    const handleLogout = async () => {
        await supabaseAuth.auth.signOut();
        router.push('/');
    };

    const normalizedSearch = searchQuery.trim().toLowerCase();
    const isSearching = normalizedSearch.length > 0;

    // Cross-tab live match counts when searching so teachers immediately see where matches exist
    const searchMatchCounts = useMemo(() => {
        if (!normalizedSearch) return null;

        const matchesSubmission = (s: TaskSubmission) =>
            s.student_name.toLowerCase().includes(normalizedSearch) ||
            s.task_title.toLowerCase().includes(normalizedSearch) ||
            (s.task_description && s.task_description.toLowerCase().includes(normalizedSearch)) ||
            (s.classroom_name && s.classroom_name.toLowerCase().includes(normalizedSearch)) ||
            (s.inventory_ref_title && s.inventory_ref_title.toLowerCase().includes(normalizedSearch)) ||
            (s.feedback_text && s.feedback_text.toLowerCase().includes(normalizedSearch));

        const validSubs = submissions.filter(s => s.student_id !== 'draft' && s.student_id !== 'no-students');

        const reviewMatches = validSubs.filter(
            s => (s.status === 'submitted' || s.status === 'reviewed') && matchesSubmission(s)
        ).length;

        const assignmentMatches = assignmentBatches.filter(b =>
            b.taskTitle.toLowerCase().includes(normalizedSearch) ||
            (b.taskDescription && b.taskDescription.toLowerCase().includes(normalizedSearch)) ||
            (b.classroomName && b.classroomName.toLowerCase().includes(normalizedSearch)) ||
            (b.inventoryRefTitle && b.inventoryRefTitle.toLowerCase().includes(normalizedSearch)) ||
            (b.submissions && b.submissions.some(s => s.student_name && s.student_name.toLowerCase().includes(normalizedSearch)))
        ).length;

        const templateMatches = templateGroups.filter(t =>
            t.taskTitle.toLowerCase().includes(normalizedSearch) ||
            (t.taskDescription && t.taskDescription.toLowerCase().includes(normalizedSearch)) ||
            (t.inventoryRefTitle && t.inventoryRefTitle.toLowerCase().includes(normalizedSearch)) ||
            (t.fileName && t.fileName.toLowerCase().includes(normalizedSearch))
        ).length;

        const completedMatches = validSubs.filter(
            s => s.status === 'approved' && matchesSubmission(s)
        ).length;

        return {
            review: reviewMatches,
            assignments: assignmentMatches,
            templates: templateMatches,
            completed: completedMatches,
            total: reviewMatches + assignmentMatches + templateMatches + completedMatches
        };
    }, [normalizedSearch, submissions, assignmentBatches, templateGroups]);

    if (loading) {
        return (
            <div className="h-screen w-full flex flex-col items-center justify-center bg-[#f8f8f6] dark:bg-[#221d10]">
                <Loader2 className="w-10 h-10 animate-spin text-[#ecb613] mb-4" />
                <p className="font-bold text-slate-600 dark:text-slate-400">Loading tasks dashboard...</p>
            </div>
        );
    }

    const awaitingCount = submissions.filter(s => s.status === 'submitted' && s.student_id !== 'draft' && s.student_id !== 'no-students').length;
    const revisionCount = submissions.filter(s => s.status === 'reviewed' && s.student_id !== 'draft' && s.student_id !== 'no-students').length;
    const unresolvedReviewCount = awaitingCount + revisionCount;
    const completedCount = submissions.filter(s => s.status === 'approved' && s.student_id !== 'draft' && s.student_id !== 'no-students').length;
    const activeAssignmentsCount = assignmentBatches.filter(b => !b.isDraft).length;
    const templatesCount = templateGroups.length;

    const handleClearSearch = () => {
        setSearchQuery('');
        searchInputRef.current?.focus();
    };

    const assignmentViewSwitcher = (
        <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl shrink-0">
            <button
                type="button"
                onClick={() => setAssignmentViewMode('by_assignment')}
                className={`min-h-[36px] flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    assignmentViewMode === 'by_assignment'
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
            >
                <ClipboardList className="w-3.5 h-3.5 text-amber-600" />
                <span>By Task</span>
            </button>
            <button
                type="button"
                onClick={() => setAssignmentViewMode('by_student')}
                className={`min-h-[36px] flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    assignmentViewMode === 'by_student'
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
            >
                <Users className="w-3.5 h-3.5 text-indigo-600" />
                <span>By Student</span>
            </button>
        </div>
    );

    const tabsMeta: Array<{
        id: TasksTab;
        label: string;
        icon: React.ComponentType<{ className?: string }>;
        count: number;
        matchCount: number | null;
        highlight: boolean;
    }> = [
        {
            id: 'review',
            label: 'Review',
            icon: Inbox,
            count: unresolvedReviewCount,
            matchCount: searchMatchCounts ? searchMatchCounts.review : null,
            highlight: unresolvedReviewCount > 0
        },
        {
            id: 'assignments',
            label: 'Assignments',
            icon: ClipboardList,
            count: activeAssignmentsCount,
            matchCount: searchMatchCounts ? searchMatchCounts.assignments : null,
            highlight: false
        },
        {
            id: 'templates',
            label: 'Templates',
            icon: Library,
            count: templatesCount,
            matchCount: searchMatchCounts ? searchMatchCounts.templates : null,
            highlight: false
        },
        {
            id: 'completed',
            label: 'Completed',
            icon: CheckCircle2,
            count: completedCount,
            matchCount: searchMatchCounts ? searchMatchCounts.completed : null,
            highlight: false
        }
    ];

    return (
        <div className={`text-slate-900 dark:text-slate-100 min-h-screen flex font-sans ${isPopup ? 'bg-transparent' : 'bg-[#f8f8f6] dark:bg-[#221d10]'}`}>
            {!isPopup && <TeacherSidebar teacherProfile={teacherProfile} handleLogout={handleLogout} />}

            <main className={`flex-1 flex flex-col min-w-0 overflow-x-hidden ${isPopup ? 'hidden' : ''}`}>
                <TeacherHeader 
                    title="Tasks & Assignments" 
                    avatarUrl={teacherProfile?.profile_pic_url}
                    userName={teacherProfile?.name}
                    backLink={teacherProfile?.role === 'admin' ? '/admin-dashboard' : '/teacher-dashboard'}
                />

                <div className="p-3 sm:p-5 lg:p-6 space-y-4 max-w-[1680px] w-full mx-auto flex-1">
                    {/* Top Action Header Bar */}
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                        <div>
                            <h1 className="admin-page-title">
                                Tasks & Assignments
                            </h1>
                            <p className="admin-page-subtitle">
                                Search tasks, review submissions, and manage classroom assignments in one place.
                            </p>
                        </div>

                        <button
                            type="button"
                            onClick={() => {
                                setEditingTaskId(null);
                                setInitialCreateData(null);
                                setIsCreateModalOpen(true);
                            }}
                            className="min-h-[42px] px-4 py-2 bg-[#ecb613] hover:bg-[#ecb613]/90 text-slate-900 font-black text-xs sm:text-sm rounded-xl shadow-sm hover:shadow-md transition-all flex items-center gap-1.5 active:scale-95 cursor-pointer"
                        >
                            <Plus className="w-4 h-4 stroke-[3]" />
                            <span>New Task</span>
                        </button>
                    </div>

                    {/* Unified Search & Navigation Workspace Bar */}
                    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 shadow-xs overflow-hidden">
                        {/* Prominent Global Task Search Input */}
                        <div className="p-3 sm:p-3.5 border-b border-slate-100 dark:border-slate-800/80">
                            <div className="relative flex items-center">
                                <Search className="w-4 h-4 sm:w-5 sm:h-5 text-slate-400 absolute left-3.5 pointer-events-none" />
                                <input
                                    ref={searchInputRef}
                                    type="text"
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Escape') {
                                            if (searchQuery) {
                                                setSearchQuery('');
                                            } else {
                                                searchInputRef.current?.blur();
                                            }
                                        }
                                    }}
                                    placeholder="Search tasks, students, classrooms, or curriculum topics..."
                                    aria-label="Search tasks, students, classrooms, or curriculum topics"
                                    className="w-full pl-10 sm:pl-11 pr-20 py-2.5 sm:py-3 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-[#ecb613] focus:ring-2 focus:ring-[#ecb613]/25 transition-all"
                                />
                                {isSearching ? (
                                    <button
                                        type="button"
                                        onClick={handleClearSearch}
                                        className="absolute right-2.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-200/80 dark:bg-slate-700 hover:bg-slate-300/80 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer"
                                        title="Clear search (Esc)"
                                    >
                                        <X className="w-3.5 h-3.5" />
                                        <span>Clear</span>
                                    </button>
                                ) : (
                                    <kbd className="hidden sm:inline-flex items-center gap-1 absolute right-3 px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-400 pointer-events-none select-none">
                                        /
                                    </kbd>
                                )}
                            </div>

                            {/* Live Cross-Tab Search Summary Strip */}
                            {isSearching && searchMatchCounts && (
                                <div className="mt-2.5 flex items-center justify-between gap-2 flex-wrap text-xs">
                                    <div className="flex items-center gap-1.5 flex-wrap text-slate-500 dark:text-slate-400">
                                        <span className="font-semibold">
                                            Found <strong className="text-slate-900 dark:text-white">{searchMatchCounts.total}</strong> {searchMatchCounts.total === 1 ? 'match' : 'matches'} across tabs:
                                        </span>
                                        {tabsMeta.map(t => {
                                            const count = t.matchCount ?? 0;
                                            if (count === 0) return null;
                                            const isCurrent = activeTab === t.id;
                                            return (
                                                <button
                                                    key={t.id}
                                                    type="button"
                                                    onClick={() => setActiveTab(t.id)}
                                                    className={`px-2 py-0.5 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                                                        isCurrent
                                                            ? 'bg-[#ecb613]/20 text-amber-900 dark:text-amber-300 border border-[#ecb613]/40'
                                                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-[#ecb613]/15 hover:text-slate-900 dark:hover:text-white'
                                                    }`}
                                                >
                                                    {t.label} ({count})
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* 4 Top-Level Views Tabs Navigation */}
                        <div className="flex items-center gap-1.5 p-2 bg-slate-50/70 dark:bg-slate-900/60 overflow-x-auto scrollbar-none whitespace-nowrap">
                            {tabsMeta.map(tab => {
                                const Icon = tab.icon;
                                const isActive = activeTab === tab.id;
                                const displayCount = isSearching ? (tab.matchCount ?? 0) : tab.count;
                                const showBadge = isSearching || displayCount > 0 || tab.id !== 'review';

                                return (
                                    <button
                                        key={tab.id}
                                        type="button"
                                        onClick={() => setActiveTab(tab.id)}
                                        className={`min-h-[40px] flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition-all shrink-0 cursor-pointer ${
                                            isActive
                                                ? 'bg-[#ecb613] text-slate-900 shadow-xs'
                                                : 'text-slate-600 dark:text-slate-400 hover:bg-white dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
                                        }`}
                                    >
                                        <Icon className="w-4 h-4 shrink-0" />
                                        <span>{tab.label}</span>
                                        {showBadge && (
                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                                                isActive
                                                    ? 'bg-slate-900 text-[#ecb613]'
                                                    : isSearching && displayCount > 0
                                                        ? 'bg-amber-500/20 text-amber-800 dark:text-amber-300'
                                                        : tab.highlight
                                                            ? 'bg-[#ecb613] text-slate-900'
                                                            : 'bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                            }`}>
                                                {displayCount}
                                            </span>
                                        )}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Active View Container */}
                    <div className="space-y-4">
                        {activeTab === 'review' && (
                            <TaskReviewQueue 
                                submissions={submissions}
                                classrooms={classrooms}
                                onReview={handleOpenReview}
                                searchQuery={searchQuery}
                                onClearSearch={handleClearSearch}
                                activeSubTab={reviewSubTab}
                                onSubTabChange={setReviewSubTab}
                            />
                        )}

                        {activeTab === 'assignments' && (
                            assignmentViewMode === 'by_assignment' ? (
                                <TaskAssignmentList 
                                    batches={assignmentBatches}
                                    classrooms={classrooms}
                                    onEditAssignment={handleEditAssignment}
                                    onDeleteAssignment={handleDeleteAssignment}
                                    onQuickUpdateDueDate={handleQuickUpdateDueDate}
                                    onReviewSubmission={handleOpenReview}
                                    onNavigateToRevisionQueue={handleNavigateToRevisionQueue}
                                    searchQuery={searchQuery}
                                    onSearchChange={setSearchQuery}
                                    onClearSearch={handleClearSearch}
                                    viewModeSwitcher={assignmentViewSwitcher}
                                />
                            ) : (
                                <TaskStudentAssignmentView 
                                    students={students}
                                    classrooms={classrooms}
                                    batches={assignmentBatches}
                                    submissions={submissions}
                                    searchQuery={searchQuery}
                                    onSearchChange={setSearchQuery}
                                    onClearSearch={handleClearSearch}
                                    viewModeSwitcher={assignmentViewSwitcher}
                                    onReviewSubmission={handleOpenReview}
                                    onEditAssignment={handleEditAssignment}
                                    onQuickUpdateDueDate={handleQuickUpdateDueDate}
                                    onNavigateToRevisionQueue={handleNavigateToRevisionQueue}
                                />
                            )
                        )}

                        {activeTab === 'templates' && (
                            <TaskTemplateLibrary 
                                templates={templateGroups}
                                onAssignFromTemplate={handleAssignFromTemplate}
                                onDeleteTemplate={handleDeleteTemplate}
                                searchQuery={searchQuery}
                                onClearSearch={handleClearSearch}
                            />
                        )}

                        {activeTab === 'completed' && (
                            <TaskCompletedList 
                                submissions={submissions}
                                classrooms={classrooms}
                                onReview={handleOpenReview}
                                searchQuery={searchQuery}
                                onClearSearch={handleClearSearch}
                            />
                        )}
                    </div>
                </div>
            </main>

            {/* Desktop Review Drawer */}
            <ReviewDrawer 
                isOpen={isDrawerOpen}
                submission={selectedSub}
                onClose={handleCloseReview}
                onSaveReview={handleSaveReview}
                isSaving={isSaving}
                nextSubmission={nextSubmissionInQueue}
                onSelectNext={handleSelectNextSubmission}
            />

            {/* Mobile Full-Screen Review Page / Sheet */}
            <MobileReviewScreen 
                isOpen={isMobileReviewOpen}
                submission={selectedSub}
                currentIndex={currentReviewIndex + 1}
                totalCount={awaitingQueue.length}
                onClose={handleCloseReview}
                onPrevious={handleSelectPreviousSubmission}
                onNext={handleSelectNextSubmission}
                hasPrevious={currentReviewIndex > 0}
                hasNext={currentReviewIndex < awaitingQueue.length - 1}
                onSaveReview={handleSaveReview}
                isSaving={isSaving}
            />

            {/* Task Creation & Assignment Dialog */}
            {isCreateModalOpen && (
                <TaskCreateDialog 
                    isOpen={isCreateModalOpen}
                    onClose={() => {
                        setIsCreateModalOpen(false);
                        setEditingTaskId(null);
                        setInitialCreateData(null);
                        if (isPopup) window.parent.postMessage('close_popup', '*');
                    }}
                    editingTaskId={editingTaskId}
                    initialData={initialCreateData}
                    classrooms={classrooms}
                    students={students}
                    previousTasks={previousTasks}
                    inventoryCategories={inventoryCategories}
                    inventoryModules={inventoryModules}
                    inventoryChapters={inventoryChapters}
                    inventoryLessons={inventoryLessons}
                    onSaveTask={handleSaveTaskDialog}
                    isSaving={isSaving}
                    isPopup={isPopup}
                />
            )}
        </div>
    );
}
