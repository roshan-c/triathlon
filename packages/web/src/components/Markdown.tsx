import ReactMarkdown from "react-markdown";
import type { Components } from "react-markdown";
import remarkGfm from "remark-gfm";

interface MarkdownProps {
  children: string;
  className?: string;
}

const markdownComponents: Components = {
  img: ({ src, alt, title }) => (
    <img
      src={src}
      alt={alt ?? ""}
      title={title}
      loading="lazy"
      className="my-2 max-w-full rounded-lg border border-line"
    />
  ),
};

export function Markdown({ children, className }: MarkdownProps) {
  const classes = className === undefined ? "markdown-body" : `markdown-body ${className}`;

  return (
    <div className={classes}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
        {children}
      </ReactMarkdown>
    </div>
  );
}
