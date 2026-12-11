import {
    BookOpen,
    Clock,
    Compass,
    Download,
    Folder,
    FolderOpen,
    HardDrive,
    Library,
    Plus,
    RefreshCw,
    ShieldAlert,
    ShieldCheck,
} from 'lucide-react';
import { formatBytes } from '../api/client';
import type { ActiveNav, AuthStatus, LibrarySummary } from '../api/types';

interface SidebarProps {
    activeNav: ActiveNav;
    selectedDiscipline: string;
    summary?: LibrarySummary;
    authStatus?: AuthStatus;
    activeJobsCount: number;
    refreshingAuth: boolean;
    onSelectLibraryFolder: (discipline: string) => void;
    onSelectNav: (nav: ActiveNav) => void;
    onOpenImport: () => void;
    onRefreshAuth: () => void;
}

const DISCIPLINES = [
    { id: 'history', label: 'History' },
    { id: 'archaeology', label: 'Archaeology' },
    { id: 'philosophy', label: 'Philosophy' },
    { id: 'humanities', label: 'Humanities' },
];

export function Sidebar({
    activeNav,
    selectedDiscipline,
    summary,
    authStatus,
    activeJobsCount,
    refreshingAuth,
    onSelectLibraryFolder,
    onSelectNav,
    onOpenImport,
    onRefreshAuth,
}: SidebarProps) {
    const authOk = Boolean(authStatus?.ok);
    const authExists = Boolean(authStatus?.authStateExists);

    return (
        <aside className="flex h-full w-60 shrink-0 flex-col border-r border-[#E5E7EB] bg-[#F8FAFD] px-3 py-3 select-none">
            {/* Brand header */}
            <div className="mb-3 flex items-center gap-2.5 px-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1A73E8] text-white shadow-xs">
                    <BookOpen className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                    <div className="truncate text-[14px] font-semibold tracking-tight text-[#1F2937]">
                        Human Hub
                    </div>
                    <div className="truncate text-[11px] text-[#5F6368]">Research Library</div>
                </div>
            </div>

            {/* Google Drive "+ New" CTA */}
            <button
                type="button"
                onClick={onOpenImport}
                className="mb-4 flex items-center gap-2.5 rounded-2xl border border-[#DADCE0] bg-white px-4 py-2.5 text-[13px] font-medium text-[#1F2937] shadow-xs transition hover:bg-[#F1F5FB] hover:shadow-sm active:scale-[0.99]"
            >
                <Plus className="h-4 w-4 text-[#1A73E8]" />
                <span>Import DOI / URL</span>
            </button>

            {/* Primary Navigation */}
            <nav className="flex-1 space-y-1 overflow-y-auto pr-0.5">
                <button
                    type="button"
                    onClick={() => onSelectLibraryFolder('all')}
                    className={`flex w-full items-center justify-between rounded-full px-3 py-2 text-[13px] font-medium transition ${
                        activeNav === 'library' && selectedDiscipline === 'all'
                            ? 'bg-[#E8F0FE] text-[#1557B0]'
                            : 'text-[#374151] hover:bg-[#ECEFF4]'
                    }`}
                >
                    <span className="flex items-center gap-2.5">
                        <Library className="h-4 w-4" />
                        <span>My Library</span>
                    </span>
                    <span className="text-[11px] text-[#5F6368]">
                        {summary?.downloadedPapers ?? 0}
                    </span>
                </button>

                {/* Discipline Folder Tree */}
                <div className="ml-3 space-y-0.5 border-l border-[#E5E7EB] pl-2.5 pt-0.5">
                    {DISCIPLINES.map((disc) => {
                        const isActive =
                            activeNav === 'library' && selectedDiscipline === disc.id;
                        const count = summary?.disciplines?.[disc.id] ?? 0;
                        return (
                            <button
                                key={disc.id}
                                type="button"
                                onClick={() => onSelectLibraryFolder(disc.id)}
                                className={`flex w-full items-center justify-between rounded-full px-2.5 py-1.5 text-[12.5px] transition ${
                                    isActive
                                        ? 'bg-[#E8F0FE] font-medium text-[#1557B0]'
                                        : 'text-[#4B5563] hover:bg-[#ECEFF4]'
                                }`}
                            >
                                <span className="flex items-center gap-2">
                                    {isActive ? (
                                        <FolderOpen className="h-3.5 w-3.5 text-[#1A73E8]" />
                                    ) : (
                                        <Folder className="h-3.5 w-3.5 text-[#5F6368]" />
                                    )}
                                    <span>{disc.label}</span>
                                </span>
                                <span className="text-[11px] text-[#6B7280]">{count}</span>
                            </button>
                        );
                    })}
                </div>

                <div className="my-2 border-t border-[#E5E7EB]" />

                <button
                    type="button"
                    onClick={() => onSelectNav('discover')}
                    className={`flex w-full items-center justify-between rounded-full px-3 py-2 text-[13px] font-medium transition ${
                        activeNav === 'discover'
                            ? 'bg-[#E8F0FE] text-[#1557B0]'
                            : 'text-[#374151] hover:bg-[#ECEFF4]'
                    }`}
                >
                    <span className="flex items-center gap-2.5">
                        <Compass className="h-4 w-4" />
                        <span>Discover Online</span>
                    </span>
                    <span className="rounded-full bg-[#E4F7FB] px-1.5 py-0.5 text-[10px] font-medium text-[#007B83]">
                        OA + CUHK
                    </span>
                </button>

                <button
                    type="button"
                    onClick={() => onSelectNav('queue')}
                    className={`flex w-full items-center justify-between rounded-full px-3 py-2 text-[13px] font-medium transition ${
                        activeNav === 'queue'
                            ? 'bg-[#E8F0FE] text-[#1557B0]'
                            : 'text-[#374151] hover:bg-[#ECEFF4]'
                    }`}
                >
                    <span className="flex items-center gap-2.5">
                        <Clock className="h-4 w-4" />
                        <span>Download Queue</span>
                    </span>
                    {activeJobsCount > 0 && (
                        <span className="rounded-full bg-[#1A73E8] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                            {activeJobsCount}
                        </span>
                    )}
                </button>
            </nav>

            {/* Footer: CUHK Session Pill + Storage + Quick Export */}
            <div className="mt-3 space-y-2.5 border-t border-[#E5E7EB] pt-3">
                <div className="rounded-xl border border-[#E5E7EB] bg-white p-2.5">
                    <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-[12px] font-medium text-[#1F2937]">
                            {authOk ? (
                                <ShieldCheck className="h-3.5 w-3.5 text-[#137333]" />
                            ) : (
                                <ShieldAlert className="h-3.5 w-3.5 text-[#B06000]" />
                            )}
                            <span>
                                {authOk
                                    ? 'CUHK Connected'
                                    : authExists
                                      ? 'CUHK Unverified'
                                      : 'Open-Access Only'}
                            </span>
                        </span>
                        <button
                            type="button"
                            onClick={onRefreshAuth}
                            disabled={refreshingAuth}
                            title="Verify CUHK institutional session"
                            className="rounded-md p-1 text-[#5F6368] hover:bg-[#F3F4F6] disabled:opacity-50"
                        >
                            <RefreshCw
                                className={`h-3.5 w-3.5 ${refreshingAuth ? 'animate-spin' : ''}`}
                            />
                        </button>
                    </div>
                    <p className="mt-1 text-[11px] leading-snug text-[#5F6368]">
                        {authOk
                            ? 'EZproxy active for paywalled journals.'
                            : authExists
                              ? authStatus?.reason ?? 'Click refresh to verify CUHK cookies.'
                              : 'Free OA ready. Run pnpm run auth:login for CUHK.'}
                    </p>
                </div>

                <div className="px-1.5">
                    <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-[#4B5563]">
                        <HardDrive className="h-3.5 w-3.5 text-[#5F6368]" />
                        <span>
                            {summary?.downloadedPdfs ?? 0} PDFs ·{' '}
                            {formatBytes(summary?.totalStorageBytes)}
                        </span>
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                        <a
                            href="/api/export/bibtex"
                            className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2 py-1 text-[11px] font-medium text-[#374151] transition hover:bg-[#F3F4F6]"
                        >
                            <Download className="h-3 w-3" />
                            BibTeX
                        </a>
                        <a
                            href="/api/export/csl-json"
                            className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2 py-1 text-[11px] font-medium text-[#374151] transition hover:bg-[#F3F4F6]"
                        >
                            <Download className="h-3 w-3" />
                            CSL-JSON
                        </a>
                    </div>
                </div>
            </div>
        </aside>
    );
}
