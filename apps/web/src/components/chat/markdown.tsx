"use client";

import { Check, Copy } from "lucide-react";
import { isValidElement, memo, useState, type ReactElement, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { openExternal } from "@/lib/desktop";
import { cn, copyText } from "@/lib/utils";

function textOf(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement(node)) return textOf((node.props as { children?: ReactNode }).children);
  return "";
}

export function CodeBlock({ code, lang }: { code: string; lang?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="code-block group/code relative overflow-hidden rounded-2xl border border-border bg-surface">
      <div className="flex h-9 items-center justify-between border-b border-border pr-1.5 pl-3.5">
        <span className="font-mono text-[11.5px] text-muted">{lang || "code"}</span>
        <button
          onClick={async () => {
            if (await copyText(code)) {
              setCopied(true);
              setTimeout(() => setCopied(false), 1400);
            }
          }}
          className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] text-muted transition-colors duration-[120ms] hover:bg-hover hover:text-fg"
        >
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
          {copied ? "Kopiert" : "Kopieren"}
        </button>
      </div>
      <pre className="selectable overflow-x-auto px-3.5 py-3 font-mono text-[12.5px] leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  );
}

const components: Components = {
  pre({ children }) {
    const child = Array.isArray(children) ? children[0] : children;
    if (isValidElement(child)) {
      const props = (child as ReactElement<{ className?: string; children?: ReactNode }>).props;
      const lang = /language-([\w+-]+)/.exec(props.className ?? "")?.[1];
      return <CodeBlock code={textOf(props.children).replace(/\n$/, "")} lang={lang} />;
    }
    return <pre>{children}</pre>;
  },
  a({ href, children }) {
    return (
      <a
        href={href}
        onClick={(e) => {
          if (!href) return;
          e.preventDefault();
          openExternal(href);
        }}
        draggable={false}
      >
        {children}
      </a>
    );
  },
  img({ src, alt }) {
    return typeof src === "string" ? <img src={src} alt={alt ?? ""} draggable={false} className="max-h-80 rounded-xl" /> : null;
  },
};

export const Markdown = memo(function Markdown({ text, className }: { text: string; className?: string }) {
  return (
    <div className={cn("md selectable", className)}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
});
