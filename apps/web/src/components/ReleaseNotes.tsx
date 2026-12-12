import Markdown from 'react-markdown';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize from 'rehype-sanitize';

const releaseNoteSchema = {
  tagNames: ['a', 'blockquote', 'br', 'code', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'li', 'ol', 'p', 'pre', 'strong', 'ul'],
  attributes: { a: ['href', 'title'], ol: ['start'] },
  protocols: { href: ['https', 'http'] },
  strip: ['iframe', 'script', 'style'],
};

function releaseLink(url: string): string | null {
  try {
    const link = new URL(url);
    if ((link.protocol === 'https:' || link.protocol === 'http:') && !link.username && !link.password) return link.href;
  } catch {
    // Notes can come from different update feeds, so relative links have no known base.
  }
  return null;
}

export default function ReleaseNotes({ notes }: { notes: string }) {
  return (
    <div className="space-y-2 wrap-anywhere text-xs leading-relaxed text-zinc-300 [&_a]:text-emerald-200 [&_a]:underline [&_h1]:font-semibold [&_h2]:font-semibold [&_h3]:font-semibold [&_h4]:font-semibold [&_h5]:font-semibold [&_h6]:font-semibold [&_ol]:list-decimal [&_ol]:ps-5 [&_ul]:list-disc [&_ul]:ps-5">
      <Markdown
        rehypePlugins={[rehypeRaw, [rehypeSanitize, releaseNoteSchema]]}
        urlTransform={releaseLink}
        components={{
          a: ({ children, href, title }) => href ? <a href={href} title={title} target="_blank" rel="noreferrer">{children}</a> : <>{children}</>,
        }}
      >
        {notes}
      </Markdown>
    </div>
  );
}
