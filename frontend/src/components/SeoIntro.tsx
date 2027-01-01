/** Readable text under the login screen, so visitors (and Google) learn what HariCartX is before logging in. */
export function SeoIntro() {
  return <section className="border-t bg-white px-7 py-8 text-center text-[#17251a]">
    <div className="mx-auto max-w-md space-y-3">
      <h1 className="text-lg font-bold">HariCartX – grocery delivery for GreenGate Residences, Lucknow</h1>
      <p className="text-sm leading-6 text-gray-600">Order fresh vegetables, fruits, grocery items and daily essentials online. We currently deliver only to GreenGate Residences, and plan to launch across Lucknow later.</p>
      <a href="/about.html" className="inline-block text-sm font-semibold text-[#1b7f12] underline">About HariCartX</a>
    </div>
  </section>;
}
