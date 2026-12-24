import React from 'react';

/**
 * Renders structured Tamil textbook answers faithfully:
 * - Preserves Markdown comparison tables (from PDF Chapters 1, 4, 6, 7, 11, 12, 21, 22, 23, 26)
 * - Preserves headings, bullet points, and line breaks cleanly.
 */
export const RichAnswerText: React.FC<{ text?: string | null; className?: string }> = ({
  text,
  className = '',
}) => {
  if (!text) return null;

  const lines = text.split('\n');
  const blocks: Array<{ kind: 'table'; rows: string[][] } | { kind: 'text'; line: string }> = [];

  let i = 0;
  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('|') && lines[i].trim().endsWith('|')) {
        tableLines.push(lines[i].trim());
        i++;
      }
      const rows = tableLines
        .filter((l) => !/^\|[\s\-:|]+\|$/.test(l))
        .map((l) =>
          l
            .slice(1, -1)
            .split('|')
            .map((cell) => cell.trim())
        );
      if (rows.length > 0) {
        blocks.push({ kind: 'table', rows });
      }
    } else {
      blocks.push({ kind: 'text', line: lines[i] });
      i++;
    }
  }

  return (
    <div className={`space-y-1.5 text-slate-800 leading-relaxed ${className}`}>
      {blocks.map((block, idx) => {
        if (block.kind === 'table') {
          const [header, ...body] = block.rows;
          return (
            <div key={idx} className="overflow-x-auto my-3 rounded-lg border border-slate-200">
              <table className="min-w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-navy-800 text-white">
                    {header.map((h, ci) => (
                      <th key={ci} className="px-3 py-2 text-left font-semibold border-r border-navy-700 last:border-r-0">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {body.map((row, ri) => (
                    <tr key={ri} className={ri % 2 === 0 ? 'bg-white' : 'bg-slate-50'}>
                      {row.map((cell, ci) => (
                        <td
                          key={ci}
                          className={`px-3 py-2 border-t border-r border-slate-200 last:border-r-0 align-top ${
                            ci === 0 ? 'font-medium text-navy-900' : ''
                          }`}
                        >
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }

        const line = block.line.trim();
        if (!line) return <div key={idx} className="h-1" />;

        if (line.startsWith('[அமைப்புப் படம்')) {
          return (
            <div
              key={idx}
              className="text-xs font-semibold text-navy-700 bg-navy-50 border border-navy-100 px-2.5 py-1 rounded inline-block mt-1"
            >
              {line}
            </div>
          );
        }

        if (line.endsWith(':') && !line.startsWith('•') && !line.startsWith('–')) {
          return (
            <p key={idx} className="font-semibold text-navy-900 pt-2">
              {line}
            </p>
          );
        }

        return (
          <p key={idx} className="whitespace-pre-wrap">
            {line}
          </p>
        );
      })}
    </div>
  );
};
