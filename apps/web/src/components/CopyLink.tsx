import { useState } from 'react';

export function CopyLink({ address, label }: { address: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="copy-link">
      {/* Also selectable, for browsers that do not allow copying by script. */}
      <input
        readOnly
        value={address}
        aria-label={label}
        onFocus={(event) => event.target.select()}
      />
      <button
        type="button"
        onClick={() => {
          navigator.clipboard.writeText(address).then(
            () => setCopied(true),
            () => setCopied(false),
          );
        }}
      >
        <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
      </button>
    </div>
  );
}
