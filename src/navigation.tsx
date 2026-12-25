"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Menu, X } from "lucide-react";

export function Navigation({ children, title = "메뉴" }: { children: ReactNode; title?: string }) {
  const [mobile, setMobile] = useState(false);
  const [open, setOpen] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const media = matchMedia("(max-width: 960px)");
    const update = () => {
      drawer.current?.close();
      setOpen(false);
      setMobile(media.matches);
    };
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  if (!mobile) return <nav className="wide-nav">{children}</nav>;
  return (
    <>
      <button
        className="menu-trigger"
        aria-label="메뉴 열기"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          drawer.current?.showModal();
          setOpen(true);
        }}
      >
        <Menu />
      </button>
      <dialog
        ref={drawer}
        className="side-drawer"
        aria-label={title}
        onClose={() => setOpen(false)}
        onClick={(e) => {
          if (e.target === e.currentTarget) drawer.current?.close();
        }}
      >
        <section>
          <div>
            <strong>{title}</strong>
            <button aria-label="메뉴 닫기" onClick={() => drawer.current?.close()}>
              <X size={20} />
            </button>
          </div>
          <nav
            onClick={(e) => {
              if (e.currentTarget.contains(e.target as Node) && (e.target as Element).closest("a,button"))
                drawer.current?.close();
            }}
          >
            {children}
          </nav>
        </section>
      </dialog>
    </>
  );
}
