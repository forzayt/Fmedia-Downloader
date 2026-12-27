export default function Empty({ title, text, onHome }) {
  return (
    <div className="empty">
      <h1>{title}</h1>
      <p>{text}</p>
      <button className="btn" onClick={onHome}>Paste a link</button>
    </div>
  );
}
