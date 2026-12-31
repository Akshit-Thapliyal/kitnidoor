/** Text that rolls in when it changes, like the flaps of a station board. */
export const Rolling = ({ text }: { text: string }) => (
  <span key={text} className="rolling">
    {text}
  </span>
);
