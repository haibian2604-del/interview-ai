"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

export function MarkdownContent({ content }: { content: string }) {
  return (
    <div
      className={`whitespace-pre-line text-[15px] leading-7 text-ink [&>*+*]:mt-3 [&_a]:underline [&_a]:decoration-ink/40 [&_a]:underline-offset-4 [&_blockquote]:border-l-2 [&_blockquote]:border-ink/20 [&_blockquote]:pl-3 [&_blockquote]:text-ink/70 [&_code]:rounded-md [&_code]:border [&_code]:border-ink/20 [&_code]:bg-ink/[0.04] [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[13px] [&_h1]:font-heading [&_h1]:text-lg [&_h1]:font-semibold [&_h2]:font-heading [&_h2]:text-base [&_h2]:font-semibold [&_h3]:font-semibold [&_img]:max-w-full [&_li]:leading-7 [&_mark]:bg-ink/[0.08] [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:m-0 [&_pre]:overflow-x-auto [&_pre]:border [&_pre]:border-ink/20 [&_pre]:rounded-xl [&_pre]:bg-white [&_pre]:px-3 [&_pre]:py-2 [&_pre_code]:border-0 [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_strong]:font-semibold [&_table]:w-full [&_table]:border-collapse [&_table]:text-[13px] [&_td]:border [&_td]:border-ink/20 [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-ink/20 [&_th]:px-2 [&_th]:py-1 [&_th]:text-left [&_ul]:list-disc [&_ul]:pl-5`}
    >
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
    </div>
  );
}
