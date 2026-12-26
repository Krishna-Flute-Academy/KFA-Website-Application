import React from 'react';

export default function FeesLoading() {
    return (
        <div className="bg-[#f8f8f6] dark:bg-[#221d10] text-slate-900 dark:text-slate-100 font-sans min-h-screen">
            <div className="flex h-[100dvh] overflow-hidden">
                {/* Desktop Sidebar Skeleton */}
                <aside className="hidden lg:flex w-64 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex-col p-4 gap-3">
                    <div className="h-10 w-40 rounded-xl bg-slate-200/70 dark:bg-slate-800 animate-pulse" />
                    <div className="mt-4 space-y-2">
                        {Array.from({ length: 8 }).map((_, i) => (
                            <div key={i} className="h-10 w-full rounded-xl bg-slate-100 dark:bg-slate-800/70 animate-pulse" />
                        ))}
                    </div>
                </aside>

                <main className="flex-1 flex flex-col min-w-0 overflow-hidden">
                    {/* Header Skeleton */}
                    <div className="h-16 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 sm:px-6 flex items-center justify-between shrink-0">
                        <div className="h-6 w-40 rounded-lg bg-slate-200/80 dark:bg-slate-800 animate-pulse" />
                        <div className="flex items-center gap-3">
                            <div className="size-9 rounded-full bg-slate-200/80 dark:bg-slate-800 animate-pulse" />
                            <div className="size-9 rounded-full bg-slate-200/80 dark:bg-slate-800 animate-pulse" />
                        </div>
                    </div>

                    {/* Content Skeleton */}
                    <div className="flex-1 overflow-y-auto p-3 sm:p-6 md:p-8">
                        <div className="max-w-[1680px] mx-auto w-full space-y-5 sm:space-y-6">
                            {/* Title & Actions */}
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <div className="space-y-2">
                                    <div className="h-7 w-48 rounded-lg bg-slate-200/80 dark:bg-slate-800 animate-pulse" />
                                    <div className="h-4 w-72 max-w-full rounded-md bg-slate-200/60 dark:bg-slate-800/60 animate-pulse" />
                                </div>
                                <div className="flex gap-2">
                                    <div className="h-10 w-36 rounded-xl bg-amber-200/50 dark:bg-amber-900/30 animate-pulse" />
                                </div>
                            </div>

                            {/* Period Selector Bar */}
                            <div className="h-16 sm:h-[72px] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-between">
                                <div className="flex items-center gap-3">
                                    <div className="size-10 rounded-xl bg-amber-100/70 dark:bg-amber-950/40 animate-pulse" />
                                    <div className="space-y-1.5">
                                        <div className="h-3 w-24 rounded bg-slate-200/70 dark:bg-slate-800 animate-pulse" />
                                        <div className="h-4 w-32 rounded bg-slate-200 dark:bg-slate-700 animate-pulse" />
                                    </div>
                                </div>
                                <div className="hidden sm:block h-9 w-52 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
                            </div>

                            {/* 4 Stats Cards */}
                            <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-5">
                                {Array.from({ length: 4 }).map((_, i) => (
                                    <div
                                        key={i}
                                        className="bg-white dark:bg-slate-900 p-3.5 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-start sm:items-center gap-2.5 sm:gap-4"
                                    >
                                        <div className="size-9 sm:size-12 rounded-xl bg-slate-200/70 dark:bg-slate-800 animate-pulse shrink-0" />
                                        <div className="space-y-2 flex-1 w-full">
                                            <div className="h-3 w-20 rounded bg-slate-200/70 dark:bg-slate-800 animate-pulse" />
                                            <div className="h-6 w-24 rounded bg-slate-200 dark:bg-slate-700 animate-pulse" />
                                            <div className="h-2.5 w-28 rounded bg-slate-100 dark:bg-slate-800/70 animate-pulse" />
                                        </div>
                                    </div>
                                ))}
                            </div>

                            {/* Main Board Skeleton */}
                            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                                <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 flex gap-3 overflow-hidden">
                                    {Array.from({ length: 4 }).map((_, i) => (
                                        <div key={i} className="h-7 w-24 rounded-lg bg-slate-200/70 dark:bg-slate-800 animate-pulse shrink-0" />
                                    ))}
                                </div>
                                <div className="p-4 sm:p-6 space-y-3">
                                    <div className="h-10 w-full sm:max-w-md rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
                                    <div className="space-y-3 pt-2">
                                        {Array.from({ length: 5 }).map((_, i) => (
                                            <div key={i} className="h-16 sm:h-14 w-full rounded-xl bg-slate-100/80 dark:bg-slate-800/60 animate-pulse" />
                                        ))}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </main>
            </div>
        </div>
    );
}
