export function money(paise) {
  const value = BigInt(paise);
  const fraction = value % 100n;
  return "₹" + (value / 100n).toLocaleString("en-IN") + (fraction ? "." + String(fraction).padStart(2, "0") : "");
}
export function searchParams(form) {
  const query = new URLSearchParams();
  for (const [key, raw] of form) {
    const value = raw.trim();
    if (!value) continue;
    if (key === "minPrice" || key === "maxPrice") query.set(key, String(Math.round(Number(value) * 100)));
    else if (key === "dateFrom" || key === "dateTo") {
      const [year, month, day] = value.split("-").map(Number);
      query.set(key, new Date(year, month - 1, day + Number(key === "dateTo")).toISOString());
    } else query.set(key, value);
  }
  return query;
}
export const dateTime = value => new Date(value).toLocaleString("en-IN", {
  day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short",
});
