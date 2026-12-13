import {
    AlertTriangle,
    CheckCircle2,
    Clock,
    FileText,
    Globe,
    Loader2,
    Lock,
    Upload,
} from 'lucide-react';
import type { JobItemStatus, JobStatus } from '../api/types';

export function LocalStatusBadge({
    status,
}: {
    status: 'downloaded_pdf' | 'downloaded_html' | 'metadata_only' | 'not_downloaded';
}) {
    if (status === 'downloaded_pdf') {
        return (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#E6F4EA] px-2 py-0.5 text-[11px] font-medium text-[#137333] dark:bg-[#0D3B22] dark:text-[#81C995]">
                <CheckCircle2 className="h-3 w-3" />
                PDF
            </span>
        );
    }
    if (status === 'downloaded_html') {
        return (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F0FE] px-2 py-0.5 text-[11px] font-medium text-[#1967D2] dark:bg-[#1A355E] dark:text-[#8AB4F8]">
                <FileText className="h-3 w-3" />
                HTML
            </span>
        );
    }
    if (status === 'metadata_only') {
        return (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#F3F4F6] px-2 py-0.5 text-[11px] font-medium text-[#4B5563] dark:bg-[#282A2C] dark:text-[#9AA0A6]">
                Catalog
            </span>
        );
    }
    return null;
}

export function UploadedBadge() {
    return (
        <span className="inline-flex items-center gap-1 rounded-full bg-[#F3E8FD] px-2 py-0.5 text-[10.5px] font-medium text-[#7627BB] dark:bg-[#331F4D] dark:text-[#D7AEFB]">
            <Upload className="h-2.5 w-2.5" />
            Uploaded
        </span>
    );
}

export function AccessStrategyBadge({
    strategy,
    blocked,
}: {
    strategy: 'open_access' | 'cuhk_institutional' | 'needs_unpaywall_check';
    blocked?: boolean;
}) {
    if (strategy === 'open_access') {
        return (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#E4F7FB] px-2 py-0.5 text-[11px] font-medium text-[#007B83] dark:bg-[#0E363A] dark:text-[#78D9EC]">
                <Globe className="h-3 w-3" />
                Free OA
            </span>
        );
    }
    if (blocked) {
        return (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#FEF7E0] px-2 py-0.5 text-[11px] font-medium text-[#B06000] dark:bg-[#3F2E00] dark:text-[#FDD663]">
                <Lock className="h-3 w-3" />
                CUHK Login
            </span>
        );
    }
    return (
        <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF2FF] px-2 py-0.5 text-[11px] font-medium text-[#3730A3] dark:bg-[#1E2354] dark:text-[#A5B4FC]">
            <Lock className="h-3 w-3" />
            CUHK
        </span>
    );
}

export function DisciplineBadge({ discipline }: { discipline?: string }) {
    if (!discipline) return null;
    const label = discipline.charAt(0).toUpperCase() + discipline.slice(1);
    return (
        <span className="inline-flex items-center rounded-md border border-[#E5E7EB] bg-[#F9FAFB] px-1.5 py-0.5 text-[11px] font-medium text-[#4B5563] dark:border-[#333639] dark:bg-[#282A2C] dark:text-[#C4C7C5]">
            {label}
        </span>
    );
}

export function JobStatusBadge({ status }: { status: JobStatus | JobItemStatus }) {
    switch (status) {
        case 'completed':
        case 'pdf_saved':
            return (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#E6F4EA] px-2 py-0.5 text-[11px] font-medium text-[#137333] dark:bg-[#0D3B22] dark:text-[#81C995]">
                    <CheckCircle2 className="h-3 w-3" />
                    {status === 'pdf_saved' ? 'PDF Saved' : 'Completed'}
                </span>
            );
        case 'html_only':
            return (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F0FE] px-2 py-0.5 text-[11px] font-medium text-[#1967D2] dark:bg-[#1A355E] dark:text-[#8AB4F8]">
                    HTML Saved
                </span>
            );
        case 'skipped_existing':
            return (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#F3F4F6] px-2 py-0.5 text-[11px] font-medium text-[#4B5563] dark:bg-[#282A2C] dark:text-[#9AA0A6]">
                    Already Local
                </span>
            );
        case 'running':
        case 'downloading':
        case 'checking_oa':
            return (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F0FE] px-2 py-0.5 text-[11px] font-medium text-[#1A73E8] dark:bg-[#1A355E] dark:text-[#8AB4F8]">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    {status === 'checking_oa' ? 'Checking OA' : 'Downloading'}
                </span>
            );
        case 'pacing_wait':
        case 'queued':
        case 'pending':
            return (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#FEF7E0] px-2 py-0.5 text-[11px] font-medium text-[#B06000] dark:bg-[#3F2E00] dark:text-[#FDD663]">
                    <Clock className="h-3 w-3" />
                    {status === 'pacing_wait'
                        ? 'Anti-Bot Wait'
                        : status === 'queued'
                          ? 'Queued'
                          : 'Pending'}
                </span>
            );
        case 'auth_expired':
        case 'paywalled':
        case 'failed':
        case 'error':
            return (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#FCE8E6] px-2 py-0.5 text-[11px] font-medium text-[#C5221F] dark:bg-[#3C1414] dark:text-[#F28B82]">
                    <AlertTriangle className="h-3 w-3" />
                    {status === 'auth_expired'
                        ? 'CUHK Auth Needed'
                        : status === 'paywalled'
                          ? 'Paywalled'
                          : 'Error'}
                </span>
            );
        case 'cancelled':
            return (
                <span className="inline-flex items-center rounded-full bg-[#F3F4F6] px-2 py-0.5 text-[11px] font-medium text-[#6B7280] dark:bg-[#282A2C] dark:text-[#9AA0A6]">
                    Cancelled
                </span>
            );
    }
}
