'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabaseAuth } from '../lib/supabase-auth';
import { htmlToPlainText } from '../lib/text-utils';

interface TeacherHeaderProps {
    title: string;
    searchQuery?: string;
    onSearchChange?: (query: string) => void;
    placeholder?: string;
    showSettings?: boolean;
    showAvatar?: boolean;
    avatarUrl?: string | null;
    userName?: string;
    backLink?: string;
    children?: React.ReactNode;
}

// Module-level cache for header notifications across page navigations (avoids re-querying on every route switch)
let cachedHeaderNotifications: { userId: string; timestamp: number; data: any[] } | null = null;
const HEADER_NOTIF_CACHE_MS = 30 * 1000; // 30 seconds (realtime channel keeps it updated immediately)

export default function TeacherHeader({ 
    title, 
    searchQuery, 
    onSearchChange,
    placeholder = "Search students or tasks...",
    showSettings = false,
    showAvatar = true,
    avatarUrl,
    userName,
    backLink,
    children
}: TeacherHeaderProps) {
    const router = useRouter();
    const [notifications, setNotifications] = useState<any[]>(() => cachedHeaderNotifications?.data ?? []);
    const [showNotificationsDropdown, setShowNotificationsDropdown] = useState(false);
    const [currentUserId, setCurrentUserId] = useState<string | null>(null);
    const notifDropdownRef = useRef<HTMLDivElement>(null);

    const handleNotificationItemClick = async (notif: any) => {
        setShowNotificationsDropdown(false);
        if (!notif.is_read) {
            setNotifications(prev => {
                const next = prev.map(n => n.id === notif.id ? { ...n, is_read: true } : n);
                if (cachedHeaderNotifications) {
                    cachedHeaderNotifications = { ...cachedHeaderNotifications, data: next };
                }
                return next;
            });
            try {
                await supabaseAuth.from('notifications').update({ is_read: true }).eq('id', notif.id);
            } catch (err) {
                console.warn('Notice marking notification read:', err);
            }
        }

        if (notif.link) {
            router.push(notif.link);
            return;
        }

        const targetSlug = notif.metadata?.slug || notif.metadata?.post_id;
        if (targetSlug) {
            router.push(`/community/discussion/${targetSlug}${notif.metadata?.reply_id ? `#reply-${notif.metadata.reply_id}` : ''}`);
            return;
        }

        const typeLower = String(notif.type || '').toLowerCase();
        const titleLower = String(notif.title || '').toLowerCase();
        const messageLower = String(notif.message || '').toLowerCase();
        const fullText = `${titleLower} ${messageLower}`;

        if (typeLower === 'community' || titleLower.includes('community') || titleLower.includes('discussion') || fullText.includes('community post') || fullText.includes('replied to your comment')) {
            router.push('/community');
            return;
        }

        if (['tasks', 'task', 'submission'].includes(typeLower) || fullText.includes('task') || fullText.includes('assignment')) {
            router.push('/teacher-dashboard/tasks');
            return;
        }
    };

    // Fetch user and notifications using cached getSession (no extra getUser() round-trip)
    useEffect(() => {
        const fetchNotifications = async () => {
            try {
                const { data: { session } } = await supabaseAuth.auth.getSession();
                if (!session?.user) return;
                
                const uid = session.user.id;
                setCurrentUserId(uid);

                if (
                    cachedHeaderNotifications &&
                    cachedHeaderNotifications.userId === uid &&
                    (Date.now() - cachedHeaderNotifications.timestamp) < HEADER_NOTIF_CACHE_MS
                ) {
                    setNotifications(cachedHeaderNotifications.data);
                    return;
                }

                const { data, error } = await supabaseAuth
                    .from('notifications')
                    .select('id, user_id, title, message, type, is_read, link, metadata, created_at')
                    .eq('user_id', uid)
                    .order('created_at', { ascending: false })
                    .limit(30);

                if (error) {
                    console.warn('Notice loading notifications:', error.message || error);
                    setNotifications([]);
                    return;
                }
                const list = data || [];
                cachedHeaderNotifications = { userId: uid, timestamp: Date.now(), data: list };
                setNotifications(list);
            } catch (err: any) {
                console.warn('Notice loading notifications:', err?.message || err);
                setNotifications([]);
            }
        };

        fetchNotifications();
    }, []);

    // Realtime notifications — use a single channel, update local state on INSERT/UPDATE
    // Note: The ToastContext global channel already handles showing toast popups.
    // This channel only keeps the header dropdown list in sync.
    useEffect(() => {
        if (!currentUserId) return;

        const notifChannel = supabaseAuth
            .channel(`header-notif-${currentUserId}`)
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'notifications',
                    filter: `user_id=eq.${currentUserId}`
                },
                (payload) => {
                    if (payload.eventType === 'INSERT') {
                        setNotifications(prev => {
                            const next = [payload.new as any, ...prev];
                            if (cachedHeaderNotifications) {
                                cachedHeaderNotifications = { ...cachedHeaderNotifications, data: next, timestamp: Date.now() };
                            }
                            return next;
                        });
                    } else if (payload.eventType === 'UPDATE') {
                        setNotifications(prev => {
                            const next = prev.map(n => n.id === (payload.new as any).id ? { ...n, ...(payload.new as any) } : n);
                            if (cachedHeaderNotifications) {
                                cachedHeaderNotifications = { ...cachedHeaderNotifications, data: next, timestamp: Date.now() };
                            }
                            return next;
                        });
                    }
                }
            )
            .subscribe();

        return () => {
            supabaseAuth.removeChannel(notifChannel);
        };
    }, [currentUserId]);

    // Close dropdown on click outside
    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (notifDropdownRef.current && !notifDropdownRef.current.contains(e.target as Node)) {
                setShowNotificationsDropdown(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const markAllNotificationsAsRead = async () => {
        if (!currentUserId) return;
        try {
            const { error } = await supabaseAuth
                .from('notifications')
                .update({ is_read: true })
                .eq('user_id', currentUserId);
            if (error) throw error;
            setNotifications(prev => prev.map(n => ({ ...n, is_read: true })));
        } catch (err: any) {
            console.warn('Notice marking notifications as read:', err?.message || err);
        }
    };

    const unreadCount = notifications.filter(n => !n.is_read).length;

    return (
        <header className="min-h-14 md:min-h-16 h-auto md:h-16 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md sticky top-0 z-30 flex flex-col justify-center">
            <div className="w-full h-14 md:h-16 flex items-center justify-between gap-2 px-3 sm:px-6 md:px-8">
                <div className="flex items-center gap-2 md:gap-4 flex-1 min-w-0">
                    <button
                        onClick={() => window.dispatchEvent(new CustomEvent('kfa-toggle-sidebar'))}
                        className="md:hidden size-10 -ml-1.5 flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
                        aria-label="Toggle Menu"
                    >
                        <span className="material-symbols-outlined text-2xl select-none">menu</span>
                    </button>
                    {backLink && (
                        <Link 
                            href={backLink}
                            className="size-9 rounded-xl text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0 flex items-center justify-center"
                            aria-label="Go Back"
                        >
                            <span className="material-symbols-outlined text-2xl select-none">arrow_back</span>
                        </Link>
                    )}
                    <h2 className="text-base md:text-lg font-bold tracking-tight text-slate-800 dark:text-white truncate min-w-0">{title}</h2>
                    {onSearchChange && (
                        <div className="hidden md:flex items-center flex-1 max-w-xs sm:max-w-md w-full">
                            <div className="h-4 w-px bg-slate-200 dark:bg-slate-700 mx-2 shrink-0"></div>
                            <div className="relative group w-full">
                                <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xl group-focus-within:text-[#ecb613] select-none">search</span>
                                <input
                                    className="bg-slate-100 dark:bg-slate-800 border-none rounded-lg pl-10 pr-4 py-1.5 text-sm w-full focus:ring-2 focus:ring-[#ecb613]/20 transition-all outline-none text-slate-700 dark:text-slate-200 placeholder-slate-400 dark:placeholder-slate-500"
                                    placeholder={placeholder}
                                    type="text"
                                    value={searchQuery ?? ''}
                                    onChange={(e) => onSearchChange(e.target.value)}
                                />
                            </div>
                        </div>
                    )}
                </div>
                <div className="flex items-center gap-1.5 sm:gap-3 shrink-0 ml-2">
                    {children}
                    
                    {/* Notifications Button */}
                    <div className="relative" ref={notifDropdownRef}>
                        <button 
                            onClick={() => setShowNotificationsDropdown(!showNotificationsDropdown)}
                            className="size-9 sm:size-10 flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-400 hover:bg-[#ecb613]/10 hover:text-[#ecb613] transition-colors relative" 
                            aria-label="Notifications"
                        >
                            <span className="material-symbols-outlined text-xl sm:text-2xl">
                                {unreadCount > 0 ? 'notifications_active' : 'notifications'}
                            </span>
                            {unreadCount > 0 && (
                                <span className="absolute top-2 right-2 sm:top-2.5 sm:right-2.5 size-2 bg-red-500 rounded-full border-2 border-white dark:border-slate-900"></span>
                            )}
                        </button>

                        {showNotificationsDropdown && (
                            <div className="fixed sm:absolute left-3 right-3 sm:left-auto sm:right-0 top-[4rem] sm:top-full sm:mt-2 sm:w-80 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl py-2 z-50 animate-in fade-in slide-in-from-top-2 duration-200">
                                <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-700 flex items-center justify-between">
                                    <span className="font-bold text-sm text-slate-800 dark:text-white">Notifications</span>
                                    {unreadCount > 0 && (
                                        <button 
                                            onClick={markAllNotificationsAsRead}
                                            className="text-xs text-[#b45309] dark:text-[#ecb613] hover:underline font-semibold"
                                        >
                                            Mark all as read
                                        </button>
                                    )}
                                </div>
                                
                                <div className="max-h-[60vh] sm:max-h-72 overflow-y-auto">
                                    {notifications.length === 0 ? (
                                        <div className="px-4 py-8 text-center text-slate-400 dark:text-slate-500 text-xs">
                                            No notifications yet.
                                        </div>
                                    ) : (
                                        notifications.map((notif) => (
                                            <div 
                                                key={notif.id} 
                                                onClick={() => handleNotificationItemClick(notif)}
                                                className={`px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-700/50 transition-colors border-b border-slate-100 dark:border-slate-700 last:border-b-0 flex flex-col gap-0.5 text-left cursor-pointer ${!notif.is_read ? 'bg-amber-500/5 dark:bg-amber-500/10 font-medium' : ''}`}
                                            >
                                                <div className="flex justify-between items-start gap-2">
                                                    <span className={`text-xs text-slate-800 dark:text-slate-200 ${!notif.is_read ? 'font-bold' : ''}`}>{notif.title}</span>
                                                    <span className="text-[10px] text-slate-400 dark:text-slate-500 shrink-0">
                                                        {new Date(notif.created_at).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                                                    </span>
                                                </div>
                                                <span className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">{htmlToPlainText(notif.message)}</span>
                                            </div>
                                        ))
                                    )}
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Help/About button if not showing avatar */}
                    {!showAvatar && (
                        <button className="hidden sm:flex size-10 items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-[#ecb613]/10 hover:text-[#ecb613] transition-colors" aria-label="Help">
                            <span className="material-symbols-outlined">help_outline</span>
                        </button>
                    )}

                    {/* User profile picture if showAvatar is enabled */}
                    {showAvatar && (
                        <Link 
                            href="/teacher-dashboard/settings"
                            className="flex items-center gap-2 group"
                            title="Profile Settings"
                        >
                            <div className="size-9 sm:size-10 rounded-full overflow-hidden border-2 border-amber-500/20 shadow-sm cursor-pointer group-hover:border-amber-500/60 transition-all select-none bg-amber-500/10 flex items-center justify-center shrink-0">
                                {avatarUrl ? (
                                    <img 
                                        src={avatarUrl} 
                                        alt={userName || "User profile"} 
                                        className="w-full h-full object-cover" 
                                    />
                                ) : (
                                    <span className="text-xs font-black text-amber-600 dark:text-amber-400">
                                        {userName ? userName.charAt(0).toUpperCase() : 'U'}
                                    </span>
                                )}
                            </div>
                            {userName && (
                                <span className="hidden lg:inline-block text-xs font-bold text-slate-700 dark:text-slate-200 group-hover:text-[#b45309] dark:group-hover:text-[#ecb613] transition-colors truncate max-w-[120px]">
                                    {userName}
                                </span>
                            )}
                        </Link>
                    )}
                </div>
            </div>

            {/* Mobile Search Input Row */}
            {onSearchChange && (
                <div className="px-3 pb-2.5 pt-1 md:hidden w-full border-t border-slate-100 dark:border-slate-800/50 bg-white/60 dark:bg-slate-900/60">
                    <div className="relative group w-full">
                        <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xl group-focus-within:text-[#ecb613] select-none">search</span>
                        <input
                            className="bg-slate-100 dark:bg-slate-800 border-none rounded-xl pl-10 pr-9 py-2 text-sm w-full focus:ring-2 focus:ring-[#ecb613]/30 transition-all outline-none text-slate-700 dark:text-slate-200 placeholder-slate-400 dark:placeholder-slate-500"
                            placeholder={placeholder}
                            type="text"
                            value={searchQuery ?? ''}
                            onChange={(e) => onSearchChange(e.target.value)}
                        />
                        {searchQuery && (
                            <button
                                type="button"
                                onClick={() => onSearchChange('')}
                                className="absolute right-2 top-1/2 -translate-y-1/2 size-7 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                                aria-label="Clear search"
                            >
                                <span className="material-symbols-outlined text-base">close</span>
                            </button>
                        )}
                    </div>
                </div>
            )}
        </header>
    );
}
