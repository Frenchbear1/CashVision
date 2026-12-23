import type { ComponentChildren } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { Icon } from "./icons";
/** Bottom sheet on the native dialog element, which handles focus and Escape for us. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ComponentChildren }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} class="sheet" aria-label={title} onClose={onClose} onClick={e => { if (e.target === ref.current) ref.current?.close(); }}>
      <div class="sheet-body">
        <header><h2>{title}</h2><button class="icon" aria-label="Close" onClick={() => ref.current?.close()}><Icon n="close" /></button></header>
        {children}
      </div>
    </dialog>
  );
}
