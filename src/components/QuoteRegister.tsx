import { useCallback, useEffect, useState } from "react";
import { QuotePreview } from "./QuotePreview";
import { QUOTE_TYPE_LABELS, formatDateYmd, type QuoteType } from "../lib/clientQuote";
import { fetchRegisterQuotes, type RegisterQuote } from "../lib/quoteRegister";
import { errorMessage } from "../lib/errors";

const COMPANY_LABELS: Record<QuoteType, string> = {
  african_nomad: "African Nomad",
  nsa: "NSA (print-only)",
  tuscany: "Tuscany",
};

function money(value: number): string {
  return `R ${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Every quote printed or downloaded from a job sheet, newest first. */
export function QuoteRegister() {
  const [quotes, setQuotes] = useState<RegisterQuote[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [company, setCompany] = useState<QuoteType | "">("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<RegisterQuote | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setQuotes(await fetchRegisterQuotes());
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const term = search.trim().toLowerCase();
  const shown = quotes.filter(
    (q) =>
      (!company || q.quoteType === company) &&
      (!from || q.quoteDate >= from) &&
      (!to || q.quoteDate <= to) &&
      (!term || q.customerName.toLowerCase().includes(term) || String(q.quoteNumber).includes(term)),
  );

  return (
    <div className="quote-register">
      <div className="form-grid quote-register-filters">
        <label className="field">
          <span>Company</span>
          <select value={company} onChange={(e) => setCompany(e.target.value as QuoteType | "")}>
            <option value="">All</option>
            {(Object.keys(COMPANY_LABELS) as QuoteType[]).map((type) => (
              <option key={type} value={type}>
                {COMPANY_LABELS[type]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>From</span>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="field">
          <span>To</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <label className="field">
          <span>Search customer or number</span>
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
      </div>

      {error && <div className="banner banner-error">{error}</div>}
      {loading ? (
        <p>Loading quotes…</p>
      ) : shown.length === 0 ? (
        <p>{quotes.length === 0 ? "No quotes printed yet." : "No quotes match these filters."}</p>
      ) : (
        <div className="quote-register-scroll">
          <table className="quote-register-table">
            <thead>
              <tr>
                <th>Number</th>
                <th>Date</th>
                <th>Company</th>
                <th>Customer</th>
                <th>Job sheet</th>
                <th className="num">Total</th>
                <th className="num">Printed / downloaded</th>
                <th>Last printed / downloaded</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((q) => (
                <tr key={q.id}>
                  <td>
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => setOpen(q)}
                      aria-label={`Open ${QUOTE_TYPE_LABELS[q.quoteType]} ${q.quoteNumber}`}
                    >
                      {q.quoteNumber}
                    </button>
                  </td>
                  <td>{formatDateYmd(q.quoteDate)}</td>
                  <td>{COMPANY_LABELS[q.quoteType]}</td>
                  <td>{q.customerName}</td>
                  <td>{q.jobSheetId ? q.jobSheetId.slice(0, 8) : "deleted"}</td>
                  <td className="num">{money(q.total)}</td>
                  <td className="num">
                    {q.printCount} / {q.downloadCount}
                  </td>
                  <td>{q.lastPrintedAt
                      ? new Date(q.lastPrintedAt).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg" })
                      : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {open && (
        <QuotePreview
          issued={open}
          onClose={() => {
            setOpen(null);
            void load();
          }}
        />
      )}
    </div>
  );
}
