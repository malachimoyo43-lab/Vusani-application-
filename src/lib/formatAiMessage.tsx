import React from 'react';

function renderInlineBold(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*\n]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export const FormattedAiMessage: React.FC<{ content: string }> = ({ content }) => {
  const lines = String(content || '').split('\n');

  return (
    <div className="ai-message space-y-1.5">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trimEnd();
        if (!line.trim()) {
          return <div key={idx} className="h-1.5" />;
        }

        const h3Match = line.match(/^#{1,3}\s+(.+)$/);
        if (h3Match) {
          return <h3 key={idx}>{renderInlineBold(h3Match[1])}</h3>;
        }

        return <p key={idx}>{renderInlineBold(line)}</p>;
      })}
    </div>
  );
};
