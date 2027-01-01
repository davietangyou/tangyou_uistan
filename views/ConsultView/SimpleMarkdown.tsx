import React from 'react';

/**
 * Lightweight, zero-dependency, XSS-safe Markdown renderer for Consult messages.
 * Replaces react-markdown (~130 KB AST pipeline) while preserving the exact
 * semantic tags (<p>, <strong>, <em>, <code>, <ul>, <ol>, <li>, <h1-h6>, <a>)
 * styled by .ds-consult-md.
 */

const SAFE_URL_RE = /^(https?:\/\/|mailto:)/i;
const INLINE_RE_SRC = '\\*\\*(.+?)\\*\\*|__(.+?)__|(?<!\\*)\\*(?!\\*)([^*]+?)\\*(?!\\*)|`([^`]+?)`|\\[([^\\]]+?)\\]\\(([^)\\s]+)\\)';

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
    const out: React.ReactNode[] = [];
    let lastIndex = 0;
    let partIdx = 0;
    const re = new RegExp(INLINE_RE_SRC, 'g');
    let match: RegExpExecArray | null;
    while ((match = re.exec(text)) !== null) {
        if (match.index > lastIndex) {
            out.push(text.slice(lastIndex, match.index));
        }
        const key = `${keyPrefix}-${partIdx++}`;
        if (match[1] !== undefined || match[2] !== undefined) {
            out.push(<strong key={key}>{renderInline(match[1] ?? match[2], key)}</strong>);
        } else if (match[3] !== undefined) {
            out.push(<em key={key}>{renderInline(match[3], key)}</em>);
        } else if (match[4] !== undefined) {
            out.push(<code key={key}>{match[4]}</code>);
        } else if (match[5] !== undefined && match[6] !== undefined) {
            const href = match[6];
            if (SAFE_URL_RE.test(href)) {
                out.push(
                    <a key={key} href={href} target="_blank" rel="noopener noreferrer">
                        {match[5]}
                    </a>,
                );
            } else {
                out.push(match[5]);
            }
        }
        lastIndex = re.lastIndex;
    }
    if (lastIndex < text.length) {
        out.push(text.slice(lastIndex));
    }
    return out;
}

const UL_RE = /^\s*[-*+]\s+(.*)$/;
const OL_RE = /^\s*\d+\.\s+(.*)$/;
const HEADING_RE = /^(#{1,6})\s+(.*)$/;
const QUOTE_RE = /^>\s?(.*)$/;

function parseBlocks(raw: string): React.ReactNode[] {
    const normalized = raw.replace(/\\n/g, '\n').replace(/<br\s*\/?>/gi, '\n');
    const lines = normalized.split(/\r?\n/);
    const blocks: React.ReactNode[] = [];
    let i = 0;
    let blockIdx = 0;

    while (i < lines.length) {
        const line = lines[i];
        if (!line.trim()) {
            i++;
            continue;
        }

        const headingMatch = HEADING_RE.exec(line);
        if (headingMatch) {
            const level = headingMatch[1].length;
            const Tag = (`h${level}`) as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
            const k = `b${blockIdx++}`;
            blocks.push(<Tag key={k}>{renderInline(headingMatch[2], k)}</Tag>);
            i++;
            continue;
        }

        if (UL_RE.test(line)) {
            const items: React.ReactNode[] = [];
            const k = `b${blockIdx++}`;
            let liIdx = 0;
            while (i < lines.length) {
                const m = UL_RE.exec(lines[i]);
                if (!m) break;
                const lk = `${k}-li${liIdx++}`;
                if (items.length > 0) items.push('\n');
                items.push(<li key={lk}>{renderInline(m[1], lk)}</li>);
                i++;
            }
            blocks.push(<ul key={k}>{'\n'}{items}{'\n'}</ul>);
            continue;
        }

        if (OL_RE.test(line)) {
            const items: React.ReactNode[] = [];
            const k = `b${blockIdx++}`;
            let liIdx = 0;
            while (i < lines.length) {
                const m = OL_RE.exec(lines[i]);
                if (!m) break;
                const lk = `${k}-li${liIdx++}`;
                if (items.length > 0) items.push('\n');
                items.push(<li key={lk}>{renderInline(m[1], lk)}</li>);
                i++;
            }
            blocks.push(<ol key={k}>{'\n'}{items}{'\n'}</ol>);
            continue;
        }

        if (QUOTE_RE.test(line)) {
            const quoteLines: string[] = [];
            const k = `b${blockIdx++}`;
            while (i < lines.length) {
                const m = QUOTE_RE.exec(lines[i]);
                if (!m) break;
                quoteLines.push(m[1]);
                i++;
            }
            blocks.push(<blockquote key={k}><p>{renderInline(quoteLines.join('\n'), k)}</p></blockquote>);
            continue;
        }

        // Paragraph: collect contiguous plain lines until blank line or block starter
        const paraLines: string[] = [];
        const k = `b${blockIdx++}`;
        while (
            i < lines.length &&
            lines[i].trim() !== '' &&
            !UL_RE.test(lines[i]) &&
            !OL_RE.test(lines[i]) &&
            !HEADING_RE.test(lines[i]) &&
            !QUOTE_RE.test(lines[i])
        ) {
            paraLines.push(lines[i]);
            i++;
        }
        blocks.push(<p key={k}>{renderInline(paraLines.join('\n'), k)}</p>);
    }

    return blocks;
}

export const SimpleMarkdown = React.memo(function SimpleMarkdown({content}: {content: string}) {
    const nodes = React.useMemo(() => (content ? parseBlocks(content) : null), [content]);
    return <>{nodes}</>;
});
