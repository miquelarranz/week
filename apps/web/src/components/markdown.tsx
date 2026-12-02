import ReactMarkdown from "react-markdown";

/**
 * Renders user Markdown safely. react-markdown builds React elements and never parses raw
 * HTML (no rehype-raw), so `<script>` and event handlers come out as plain text, and its
 * default URL filter drops `javascript:` links. Do not add rehype-raw or a custom urlTransform.
 */
export function Markdown({ source }: { source: string }) {
  return (
    <div className="flex flex-col gap-3 [&_a]:text-accent [&_a]:underline [&_code]:font-mono [&_h1]:text-2xl [&_h2]:text-xl [&_h3]:text-lg [&_ol]:list-decimal [&_ol]:pl-6 [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-surface [&_pre]:p-3 [&_ul]:list-disc [&_ul]:pl-6">
      <ReactMarkdown
        components={{
          a: ({ node: _node, ...props }) => (
            <a {...props} target="_blank" rel="noopener noreferrer" />
          ),
        }}
      >
        {source}
      </ReactMarkdown>
    </div>
  );
}
