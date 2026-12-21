import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, Check, Plus, Trash2, Upload } from "lucide-react";
import { api, message, type Result } from "@/lib/api";
import {
  reservedNames,
  tones,
  looks,
  policy,
  deadlines,
  standard,
  venuePath,
  tint,
  type Offer,
  type Brand,
} from "@/lib/brand";
import { CopyValue, type Workspace } from "./Workspace";
import { Identity, TicketStrip } from "../Identity";
import { Notice, Select, Spinner } from "../UI";
type Settings = Result["business"]["readBrand"];
async function logoData(file: File) {
  if (
    !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
    file.size > 5000000
  )
    throw Error();
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas"),
      ctx = canvas.getContext("2d")!;
    canvas.width = canvas.height = 144;
    const scale = 144 / Math.max(image.width, image.height),
      width = image.width * scale,
      height = image.height * scale;
    ctx.drawImage(image, (144 - width) / 2, (144 - height) / 2, width, height);
    for (const quality of [0.92, 0.76, 0.55, 0.35]) {
      const data = canvas.toDataURL("image/webp", quality);
      if (data.startsWith("data:image/webp;") && data.length <= 16000)
        return data;
    }
    throw Error();
  } finally {
    image.close();
  }
}
export function Branding({ workspace: w }: { workspace: Workspace }) {
  const { data, error } = useQuery({
    queryKey: ["branding", w.id],
    queryFn: () => api.business.readBrand.query({ companyId: w.id }),
    refetchOnWindowFocus: false,
  });
  return error ? (
    <Notice>{message(error)}</Notice>
  ) : data ? (
    <Editor workspace={w} initial={data} key={w.id} />
  ) : (
    <Spinner />
  );
}
function Editor({
  workspace: w,
  initial,
}: {
  workspace: Workspace;
  initial: Settings;
}) {
  const [brand, setBrand] = useState<Brand>(initial.brand ?? standard),
    [offers, setOffers] = useState<Offer[]>(initial.offers ?? []);
  const [slug, address] = useState(initial.slug ?? ""),
    [saved, setSaved] = useState(initial);
  const [busy, uploading] = useState(false),
    [problem, warn] = useState("");
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: () =>
      api.business.saveBrand.mutate({
        companyId: w.id,
        settings: {
          brand,
          slug: slug || null,
          offers,
          revision: saved.revision,
        },
      }),
    onSuccess: async ({ revision }) => {
      const current = { brand, offers, slug: slug || null, revision };
      setSaved(current);
      client.setQueryData(["branding", w.id], current);
      await client.invalidateQueries({ queryKey: ["workspaces"] });
    },
  });
  function edited() {
    warn("");
    save.reset();
  }
  function update(partial: Partial<Brand>) {
    edited();
    setBrand({ ...brand, ...partial });
  }
  function editOffer(i: number, partial: Partial<Offer>) {
    edited();
    setOffers(offers.map((o, n) => (n === i ? { ...o, ...partial } : o)));
  }
  const liveUrl = window.location.origin + venuePath(w.id, saved.slug);
  const widget = liveUrl + (liveUrl.includes("?") ? "&" : "?") + "widget=1";
  const embed =
    '<iframe title="Upcoming shows" src="' +
    widget.replaceAll("&", "&amp;") +
    '" width="100%" height="640" loading="lazy" style="border:0"></iframe>';
  return (
    <div className="identity-grid">
      <form
        className="identity-form"
        onSubmit={(e) => {
          e.preventDefault();
          edited();
          if (new Set(offers.map((o) => o.code)).size !== offers.length)
            return warn("Use a different name for each code.");
          if (reservedNames.includes(slug))
            return warn("That address is reserved.");
          save.mutate();
        }}
      >
        <fieldset disabled={save.isPending || busy}>
          <section className="panel identity-section">
            <h2>Booking page</h2>
            <div className="identity-upload" style={tint(brand)}>
              <Identity name={w.name} brand={brand} />
              <label className="secondary">
                <Upload size={16} />
                {busy ? "Reading…" : "Upload logo"}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (!file) return;
                    uploading(true);
                    try {
                      update({ logo: await logoData(file) });
                    } catch {
                      warn(
                        "Choose a PNG, JPG or WebP under 5 MB. A simple square logo works best.",
                      );
                    } finally {
                      uploading(false);
                    }
                  }}
                />
              </label>
              {brand.logo && (
                <button
                  type="button"
                  className="link"
                  onClick={() => update({ logo: "" })}
                >
                  Remove
                </button>
              )}
            </div>
            <label>
              Welcome line
              <input
                value={brand.headline}
                maxLength={95}
                placeholder="An evening to remember"
                onChange={(e) => update({ headline: e.target.value })}
              />
            </label>
            <div>
              <p>Accent colour · {brand.tone}</p>
              <div className="brand-tones">
                {(Object.keys(tones) as Brand["tone"][]).map((tone) => (
                  <button
                    key={tone}
                    type="button"
                    style={{ background: tones[tone] }}
                    aria-label={tone}
                    title={tone}
                    aria-pressed={tone === brand.tone}
                    onClick={() => update({ tone })}
                  >
                    {tone === brand.tone && <Check size={16} />}
                  </button>
                ))}
              </div>
            </div>
            <label>
              Short address · optional
              <input
                readOnly={!!saved.slug}
                value={slug}
                placeholder="your-cinema"
                minLength={3}
                maxLength={42}
                pattern="[a-z0-9]+(-[a-z0-9]+)*"
                title="Use lowercase letters, digits and single hyphens."
                onChange={(e) => {
                  edited();
                  address(e.target.value.toLowerCase());
                }}
              />
              <small>
                /?venue={slug || "your-cinema"} · Permanent after saving.
                Existing links keep working.
              </small>
            </label>
          </section>
          <section className="panel identity-section">
            <h2>Tickets & cancellations</h2>
            <label>
              Ticket style
              <Select
                value={brand.look}
                onChange={(e) =>
                  update({ look: e.target.value as Brand["look"] })
                }
              >
                {looks.map((look) => (
                  <option key={look}>{look}</option>
                ))}
              </Select>
            </label>
            <label>
              Ticket message
              <input
                value={brand.note}
                maxLength={100}
                placeholder="Doors open 30 minutes before the show"
                onChange={(e) => update({ note: e.target.value })}
              />
            </label>
            <label>
              Customer cancellations
              <Select
                value={brand.cutoff}
                onChange={(e) => update({ cutoff: Number(e.target.value) })}
              >
                {deadlines.map((value) => (
                  <option value={value} key={value}>
                    {policy(value)}
                  </option>
                ))}
              </Select>
            </label>
            <p className="muted">
              Applies to new tickets only. Owners and managers can still cancel
              unused bookings before showtime.
            </p>
          </section>
          <section className="panel identity-section">
            <h2>Customer loyalty</h2>
            <label>
              Member rate
              <Select
                value={brand.club ? "on" : "off"}
                onChange={(e) => update({ club: e.target.value === "on" })}
              >
                <option value="off">Off</option>
                <option value="on">10% off after five visits</option>
              </Select>
            </label>
            <p className="muted">
              Each distinct checked-in showtime counts once after the show ends.
              Members can choose this rate at checkout while enabled. Discounts
              cannot be combined.
            </p>
          </section>
          <section className="panel identity-section">
            <h2>Promo codes</h2>
            <p className="muted">
              One code per booking. Discounts round to the nearest rupee per
              seat. Leave the end date blank for no expiry.
            </p>
            {offers.map((offer, i) => (
              <div key={i} className="brand-offer">
                <label>
                  Code
                  <input
                    required
                    minLength={3}
                    maxLength={24}
                    pattern={"[A-Z0-9][A-Z0-9_\\-]{2,23}"}
                    value={offer.code}
                    placeholder="MATINEE"
                    onChange={(e) =>
                      editOffer(i, {
                        code: e.target.value.trim().toUpperCase(),
                      })
                    }
                  />
                </label>
                <label>
                  % off
                  <input
                    required
                    type="number"
                    min="1"
                    max="90"
                    value={offer.percent || ""}
                    onChange={(e) =>
                      editOffer(i, { percent: Number(e.target.value) })
                    }
                  />
                </label>
                <label>
                  Through · IST
                  <input
                    type="date"
                    value={offer.through}
                    onChange={(e) => editOffer(i, { through: e.target.value })}
                  />
                </label>
                <button
                  type="button"
                  aria-label={"Remove code " + (i + 1)}
                  className="icon-btn"
                  onClick={() => {
                    edited();
                    setOffers(offers.filter((_, n) => i !== n));
                  }}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
            <button
              type="button"
              className="secondary"
              disabled={offers.length >= 12}
              onClick={() => {
                edited();
                setOffers([...offers, { code: "", percent: 10, through: "" }]);
              }}
            >
              <Plus size={16} />
              Add code
            </button>
          </section>
          <Notice>{problem || message(save.error)}</Notice>
          <div className="biz-actions">
            <button type="submit" className="primary">
              {save.isPending ? "Saving…" : "Save changes"}
            </button>
            {save.isSuccess && <span role="status">Changes saved</span>}
          </div>
        </fieldset>
      </form>
      <aside className="identity-preview" style={tint(brand)}>
        <section className="panel identity-section">
          <span className="eyebrow">Live preview</span>
          <div className="brand-sample">
            <Identity name={w.name} brand={brand} />
            <h2>{brand.headline || "What’s on"}</h2>
            <span className="primary">
              Choose seats <ArrowUpRight size={16} />
            </span>
          </div>
          <div className={"sample-stub ticket-" + brand.look}>
            <TicketStrip name={w.name} brand={brand} />
            <div>
              <b>Opening night</b>
              <p>Studio 1 · C1, C2</p>
              <small>{policy(brand.cutoff)}</small>
            </div>
          </div>
        </section>
        <section className="panel identity-section">
          <h2>Website widget</h2>
          <p className="muted">
            Paste this HTML into your website to show the next six available
            shows. Checkout opens in a new tab.
          </p>
          {w.published ? (
            <>
              <CopyValue key={widget} value={embed} label="Widget HTML" />
              <a
                className="link"
                href={widget}
                target="_blank"
                rel="noreferrer"
              >
                Preview widget ↗
              </a>
            </>
          ) : (
            <p>Open bookings to enable the widget.</p>
          )}
        </section>
      </aside>
    </div>
  );
}
