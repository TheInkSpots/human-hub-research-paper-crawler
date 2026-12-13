import {
    BookOpen,
    Clock,
    Compass,
    Download,
    Folder,
    FolderOpen,
    HardDrive,
    Library,
    Loader2,
    LogIn,
    Plus,
    RefreshCw,
    ShieldAlert,
    ShieldCheck,
    Upload,
} from 'lucide-react';
import { formatBytes } from '../api/client';
import type { ActiveNav, AuthStatus, LibrarySummary } from '../api/types';

interface SidebarProps {
    activeNav: ActiveNav;
    selectedDiscipline: string;
    uploadedOnly: boolean;
    summary?: LibrarySummary;
    authStatus?: AuthStatus;
    activeJobsCount: number;
    refreshingAuth: boolean;
    loggingInAuth: boolean;
    onSelectLibraryFolder: (discipline: string) => void;
    onSelectMyUploads: () => void;
    onSelectNav: (nav: ActiveNav) => void;
    onOpenUpload: () => void;
    onOpenImport: () => void;
    onRefreshAuth: () => void;
    onLoginCuhk: () => void;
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
    uploadedOnly,
    summary,
    authStatus,
    activeJobsCount,
    refreshingAuth,
    loggingInAuth,
    onSelectLibraryFolder,
    onSelectMyUploads,
    onSelectNav,
    onOpenUpload,
    onOpenImport,
    onRefreshAuth,
    onLoginCuhk,
}: SidebarProps) {
    const authOk = Boolean(authStatus?.ok);
    const authExists = Boolean(authStatus?.authStateExists);
    const isLoggingIn = loggingInAuth || Boolean(authStatus?.loggingIn);
    const isExpired =
        authStatus?.status === 'auth_expired' ||
        authStatus?.status === 'expired' ||
        authStatus?.status === 'proxy_bounced';

    const authStatusLabel = authOk
        ? 'CUHK Connected'
        : isLoggingIn
          ? 'CUHK Logging In…'
          : isExpired
            ? 'CUHK Expired'
            : authExists
              ? 'CUHK Unverified'
              : 'Open-Access Only';

    return (
        <aside className="flex h-full w-60 shrink-0 flex-col border-r border-[#E5E7EB] bg-[#F8FAFD] px-3 py-3 select-none dark:border-[#333639] dark:bg-[#131314]">
            {/* Brand header */}
            <div className="mb-3 flex items-center gap-2.5 px-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1A73E8] text-white shadow-xs dark:bg-[#8AB4F8] dark:text-[#131314]">
                    <BookOpen className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                    <div className="truncate text-[14px] font-semibold tracking-tight text-[#1F2937] dark:text-[#E3E3E3]">
                        Human Hub
                    </div>
                    <div className="truncate text-[11px] text-[#5F6368] dark:text-[#9AA0A6]">
                        Research Library
                    </div>
                </div>
            </div>

            {/* Primary Creation CTAs */}
            <div className="mb-4 space-y-2">
                <button
                    type="button"
                    onClick={onOpenUpload}
                    className="flex w-full items-center gap-2.5 rounded-2xl bg-[#1A73E8] px-4 py-2.5 text-[13px] font-medium text-white shadow-xs transition hover:bg-[#1557B0] active:scale-[0.99] dark:bg-[#8AB4F8] dark:text-[#131314] dark:hover:bg-[#A8C7FA]"
                >
                    <Upload className="h-4 w-4" />
                    <span>Upload PDF</span>
                </button>
                <button
                    type="button"
                    onClick={onOpenImport}
                    className="flex w-full items-center gap-2.5 rounded-2xl border border-[#DADCE0] bg-white px-4 py-2 text-[12.5px] font-medium text-[#1F2937] shadow-2xs transition hover:bg-[#F1F5FB] active:scale-[0.99] dark:border-[#333639] dark:bg-[#1E1F20] dark:text-[#E3E3E3] dark:hover:bg-[#282A2C]"
                >
                    <Plus className="h-4 w-4 text-[#1A73E8] dark:text-[#8AB4F8]" />
                    <span>Import DOI / URL</span>
                </button>
            </div>

            {/* Primary Navigation */}
            <nav className="flex-1 space-y-1 overflow-y-auto pr-0.5">
                <button
                    type="button"
                    onClick={() => onSelectLibraryFolder('all')}
                    className={`flex w-full items-center justify-between rounded-full px-3 py-2 text-[13px] font-medium transition ${
                        activeNav === 'library' && selectedDiscipline === 'all' && !uploadedOnly
                            ? 'bg-[#E8F0FE] text-[#1557B0] dark:bg-[#1A355E] dark:text-[#8AB4F8]'
                            : 'text-[#374151] hover:bg-[#ECEFF4] dark:text-[#C4C7C5] dark:hover:bg-[#282A2C]'
                    }`}
                >
                    <span className="flex items-center gap-2.5">
                        <Library className="h-4 w-4" />
                        <span>My Library</span>
                    </span>
                    <span className="text-[11px] text-[#5F6368] dark:text-[#9AA0A6]">
                        {summary?.downloadedPapers ?? 0}
                    </span>
                </button>

                {/* Discipline Folder Tree */}
                <div className="ml-3 space-y-0.5 border-l border-[#E5E7EB] pt-0.5 pl-2.5 dark:border-[#333639]">
                    {DISCIPLINES.map((disc) => {
                        const isActive =
                            activeNav === 'library' &&
                            selectedDiscipline === disc.id &&
                            !uploadedOnly;
                        const count = summary?.disciplines?.[disc.id] ?? 0;
                        return (
                            <button
                                key={disc.id}
                                type="button"
                                onClick={() => onSelectLibraryFolder(disc.id)}
                                className={`flex w-full items-center justify-between rounded-full px-2.5 py-1.5 text-[12.5px] transition ${
                                    isActive
                                        ? 'bg-[#E8F0FE] font-medium text-[#1557B0] dark:bg-[#1A355E] dark:text-[#8AB4F8]'
                                        : 'text-[#4B5563] hover:bg-[#ECEFF4] dark:text-[#C4C7C5] dark:hover:bg-[#282A2C]'
                                }`}
                            >
                                <span className="flex items-center gap-2">
                                    {isActive ? (
                                        <FolderOpen className="h-3.5 w-3.5 text-[#1A73E8] dark:text-[#8AB4F8]" />
                                    ) : (
                                        <Folder className="h-3.5 w-3.5 text-[#5F6368] dark:text-[#9AA0A6]" />
                                    )}
                                    <span>{disc.label}</span>
                                </span>
                                <span className="text-[11px] text-[#6B7280] dark:text-[#9AA0A6]">
                                    {count}
                                </span>
                            </button>
                        );
                    })}

                    <button
                        type="button"
                        onClick={onSelectMyUploads}
                        className={`flex w-full items-center justify-between rounded-full px-2.5 py-1.5 text-[12.5px] transition ${
                            activeNav === 'library' && uploadedOnly
                                ? 'bg-[#F3E8FD] font-medium text-[#7627BB] dark:bg-[#331F4D] dark:text-[#D7AEFB]'
                                : 'text-[#4B5563] hover:bg-[#ECEFF4] dark:text-[#C4C7C5] dark:hover:bg-[#282A2C]'
                        }`}
                    >
                        <span className="flex items-center gap-2">
                            <Upload className="h-3.5 w-3.5" />
                            <span>My Uploads</span>
                        </span>
                    </button>
                </div>

                <div className="my-2 border-t border-[#E5E7EB] dark:border-[#333639]" />

                <button
                    type="button"
                    onClick={() => onSelectNav('discover')}
                    className={`flex w-full items-center justify-between rounded-full px-3 py-2 text-[13px] font-medium transition ${
                        activeNav === 'discover'
                            ? 'bg-[#E8F0FE] text-[#1557B0] dark:bg-[#1A355E] dark:text-[#8AB4F8]'
                            : 'text-[#374151] hover:bg-[#ECEFF4] dark:text-[#C4C7C5] dark:hover:bg-[#282A2C]'
                    }`}
                >
                    <span className="flex items-center gap-2.5">
                        <Compass className="h-4 w-4" />
                        <span>Discover Online</span>
                    </span>
                    <span className="rounded-full bg-[#E4F7FB] px-1.5 py-0.5 text-[10px] font-medium text-[#007B83] dark:bg-[#0E363A] dark:text-[#78D9EC]">
                        OA + CUHK
                    </span>
                </button>

                <button
                    type="button"
                    onClick={() => onSelectNav('queue')}
                    className={`flex w-full items-center justify-between rounded-full px-3 py-2 text-[13px] font-medium transition ${
                        activeNav === 'queue'
                            ? 'bg-[#E8F0FE] text-[#1557B0] dark:bg-[#1A355E] dark:text-[#8AB4F8]'
                            : 'text-[#374151] hover:bg-[#ECEFF4] dark:text-[#C4C7C5] dark:hover:bg-[#282A2C]'
                    }`}
                >
                    <span className="flex items-center gap-2.5">
                        <Clock className="h-4 w-4" />
                        <span>Download Queue</span>
                    </span>
                    {activeJobsCount > 0 && (
                        <span className="rounded-full bg-[#1A73E8] px-1.5 py-0.5 text-[10px] font-semibold text-white dark:bg-[#8AB4F8] dark:text-[#131314]">
                            {activeJobsCount}
                        </span>
                    )}
                </button>
            </nav>

            {/* Footer: CUHK Session Pill + Storage + Quick Export */}
            <div className="mt-3 space-y-2.5 border-t border-[#E5E7EB] pt-3 dark:border-[#333639]">
                <div className="rounded-xl border border-[#E5E7EB] bg-white p-2.5 dark:border-[#333639] dark:bg-[#1E1F20]">
                    <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-[12px] font-medium text-[#1F2937] dark:text-[#E3E3E3]">
                            {authOk ? (
                                <ShieldCheck className="h-3.5 w-3.5 text-[#137333] dark:text-[#81C995]" />
                            ) : isLoggingIn ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1A73E8] dark:text-[#8AB4F8]" />
                            ) : (
                                <ShieldAlert className="h-3.5 w-3.5 text-[#B06000] dark:text-[#FDD663]" />
                            )}
                            <span>{authStatusLabel}</span>
                        </span>
                        <button
                            type="button"
                            onClick={onRefreshAuth}
                            disabled={refreshingAuth || isLoggingIn}
                            title="Verify CUHK institutional session (launches EZproxy login if expired)"
                            className="rounded-md p-1 text-[#5F6368] hover:bg-[#F3F4F6] disabled:opacity-50 dark:text-[#9AA0A6] dark:hover:bg-[#282A2C]"
                        >
                            <RefreshCw
                                className={`h-3.5 w-3.5 ${refreshingAuth ? 'animate-spin' : ''}`}
                            />
                        </button>
                    </div>
                    <p className="mt-1 text-[11px] leading-snug text-[#5F6368] dark:text-[#9AA0A6]">
                        {authOk
                            ? 'EZproxy active for paywalled journals.'
                            : isLoggingIn
                              ? 'Complete CUHK ID + 2FA in the opened EZproxy browser window…'
                              : authExists
                                ? authStatus?.reason ??
                                  'Click refresh or log in via CUHK EZproxy.'
                                : 'Free OA ready. Log in via CUHK EZproxy for paywalled journals.'}
                    </p>
                    {!authOk && (
                        <button
                            type="button"
                            onClick={onLoginCuhk}
                            disabled={isLoggingIn}
                            className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#1A73E8] px-2.5 py-1.5 text-[11.5px] font-medium text-white shadow-2xs transition hover:bg-[#1557B0] disabled:opacity-60 dark:bg-[#8AB4F8] dark:text-[#131314] dark:hover:bg-[#A8C7FA]"
                        >
                            {isLoggingIn ? (
                                <>
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                    <span>Waiting for CUHK 2FA…</span>
                                </>
                            ) : (
                                <>
                                    <LogIn className="h-3 w-3" />
                                    <span>Login via CUHK EZproxy</span>
                                </>
                            )}
                        </button>
                    )}
                </div>

                <div className="px-1.5">
                    <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-[#4B5563] dark:text-[#C4C7C5]">
                        <HardDrive className="h-3.5 w-3.5 text-[#5F6368] dark:text-[#9AA0A6]" />
                        <span>
                            {summary?.downloadedPdfs ?? 0} PDFs ·{' '}
                            {formatBytes(summary?.totalStorageBytes)}
                        </span>
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                        <a
                            href="/api/export/bibtex"
                            className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2 py-1 text-[11px] font-medium text-[#374151] transition hover:bg-[#F3F4F6] dark:border-[#333639] dark:bg-[#1E1F20] dark:text-[#E3E3E3] dark:hover:bg-[#282A2C]"
                        >
                            <Download className="h-3 w-3" />
                            BibTeX
                        </a>
                        <a
                            href="/api/export/csl-json"
                            className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2 py-1 text-[11px] font-medium text-[#374151] transition hover:bg-[#F3F4F6] dark:border-[#333639] dark:bg-[#1E1F20] dark:text-[#E3E3E3] dark:hover:bg-[#282A2C]"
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
