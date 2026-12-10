import { readFile } from 'node:fs/promises';
import { extractText } from 'unpdf';

export interface PdfExtractionResult {
    text: string;
    pageCount: number;
    charsPerPage: number;
    needsOcr: boolean;
}

export const OCR_CHAR_DENSITY_THRESHOLD = 200;

/**
 * Extracts text & page count from a PDF buffer and flags scanned/image-only PDFs
 * (common in older JSTOR, Archaeology, and History backfiles) when text density is low.
 */
export async function extractPdfTextFromBuffer(
    buffer: Uint8Array | Buffer,
    ocrThreshold = OCR_CHAR_DENSITY_THRESHOLD,
): Promise<PdfExtractionResult> {
    const uint8 = new Uint8Array(buffer);
    const { totalPages, text } = await extractText(uint8, { mergePages: true });

    const cleanedText = text.trim();
    const pageCount = Math.max(totalPages, 1);
    const nonWhitespaceChars = cleanedText.replace(/\s+/g, '').length;
    const charsPerPage = Math.round(nonWhitespaceChars / pageCount);
    const needsOcr = charsPerPage < ocrThreshold;

    return {
        text: cleanedText,
        pageCount,
        charsPerPage,
        needsOcr,
    };
}

/**
 * Reads a PDF from disk and extracts its text and OCR status.
 */
export async function extractPdfTextFromFile(
    filePath: string,
    ocrThreshold = OCR_CHAR_DENSITY_THRESHOLD,
): Promise<PdfExtractionResult> {
    const buffer = await readFile(filePath);
    return extractPdfTextFromBuffer(buffer, ocrThreshold);
}
