import type { HandoverItem, HandoverResponse, Priority, State } from "../src/schema.ts";

const SECTIONS: [Priority, string][] = [["act", "Act now"], ["pending", "Pending"], ["fyi", "FYI"]];
const STATE: Record<State, string> = {
  still_open: "Still open", newly_resolved: "Newly resolved", new_tonight: "New tonight", resolved_earlier: "Resolved earlier",
};

function Item({ item, sources }: { item: HandoverItem; sources: HandoverResponse["sources"] }) {
  const summary = item.text.startsWith(`${item.title}: `) ? item.text.slice(item.title.length + 2) : item.text;
  return (
    <li className={`item ${item.priority}`}>
      <h3>{item.title} <span className="state">{STATE[item.state]}</span></h3>
      {item.action && <p className="action"><b>Suggested:</b> {item.action}</p>}
      <p className="summary">{summary}</p>
      {item.flags.length > 0 && <ul className="flags">{item.flags.map((flag) => <li key={flag}>{flag}</li>)}</ul>}
      <details>
        <summary>View {item.refs.length === 1 ? "source" : `${item.refs.length} sources`}</summary>
        {/* React renders these as text, so HTML in a log is shown, never executed. */}
        {item.refs.map((ref) => (
          <figure key={ref}><figcaption>{ref}</figcaption><blockquote>{sources[ref]?.text ?? "Source missing"}</blockquote>
            {sources[ref]?.translation && <><figcaption>English translation</figcaption><blockquote>{sources[ref].translation}</blockquote></>}</figure>
        ))}
      </details>
    </li>
  );
}

export function HandoverView({ data }: { data: HandoverResponse }) {
  const current = data.items.filter((i) => i.state !== "resolved_earlier");
  const earlier = data.items.filter((i) => i.state === "resolved_earlier");
  const list = (items: HandoverItem[]) => (
    <ul className="items">{items.map((i) => <Item key={i.refs.join()} item={i} sources={data.sources} />)}</ul>
  );
  return (
    <>
      {data.warnings.length > 0 && <div className="warnings" role="alert">{data.warnings.map((w) => <p key={w}>{w}</p>)}</div>}
      {data.items.length > 0 && SECTIONS.map(([priority, label]) => {
        const items = current.filter((i) => i.priority === priority);
        return (
          <section key={priority}>
            <h2>{label} ({items.length})</h2>
            {items.length ? list(items) : <p>Nothing logged in this group.</p>}
          </section>
        );
      })}
      {earlier.length > 0 && <details><summary>Resolved earlier ({earlier.length})</summary>{list(earlier)}</details>}
    </>
  );
}
