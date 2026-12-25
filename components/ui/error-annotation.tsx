export function ErrorAnnotation({ text }: { text: string }) {
  return (
    <p role="alert" className="rounded-xl bg-ink-red/[0.04] px-3 py-2 text-sm leading-6 text-ink-red">
      {text}
    </p>
  );
}
