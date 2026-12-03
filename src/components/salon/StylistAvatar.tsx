/** Round stylist photo, or their first letter when there is no photo. */
export function StylistAvatar({ name, photo, size = 32, ring = false }: { name: string; photo?: string | null; size?: number; ring?: boolean }) {
  const style = { width: size, height: size, fontSize: Math.round(size * 0.42) };
  const cls = `rounded-full shrink-0 ${ring ? "ring-2 ring-white shadow" : ""}`;
  if (photo) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={photo} alt="" style={style} className={`${cls} object-cover bg-track`} />;
  }
  return (
    <span aria-hidden style={style} className={`${cls} bg-brand-soft text-brand grid place-items-center font-extrabold`}>
      {name.trim().slice(0, 1).toUpperCase() || "?"}
    </span>
  );
}
