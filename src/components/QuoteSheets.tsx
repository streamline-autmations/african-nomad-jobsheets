import { forwardRef } from "react";
import anLogo from "../assets/an-logo.jpeg";
import nsaLogo from "../assets/nsa-mining-logo.jpg";
import { formatDateDmy, formatDateYmd, type QuoteSnapshot } from "../lib/clientQuote";

interface QuoteSheetProps {
  snapshot: QuoteSnapshot;
  /** null until the quote is issued on its first print/download. */
  quoteNumber: number | null;
  /** YYYY-MM-DD */
  quoteDate: string;
}

const UNASSIGNED = "(assigned when printed)";

// "R 1,150.00" — QBO's own PDF format, used on the NSA and AN quotes.
function money(value: number): string {
  return `R ${grouped(value)}`;
}

function grouped(value: number): string {
  return value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function vatLabel(subtotal: number): string {
  return `VAT @ 15% on ${money(subtotal)}`;
}

/** The printable page for any client quote; the ref is the node printed/downloaded. */
export const QuoteSheet = forwardRef<HTMLDivElement, QuoteSheetProps>(function QuoteSheet(props, ref) {
  if (props.snapshot.quoteType === "tuscany") return <TuscanyQuoteSheet ref={ref} {...props} />;
  return <LetterheadQuoteSheet ref={ref} {...props} />;
});

// African Nomad and NSA print-only quotes share NsaQuoteDocument's layout and
// CSS. The NSA one carries NSA's letterhead and logo only (AGENTS.md rule 7).
const LetterheadQuoteSheet = forwardRef<HTMLDivElement, QuoteSheetProps>(function LetterheadQuoteSheet(
  { snapshot, quoteNumber, quoteDate },
  ref,
) {
  const { letterhead: lh, fields: f, lines, totals } = snapshot;
  const isNsa = snapshot.quoteType === "nsa";
  return (
    <div className={isNsa ? "nsa-quote-print nsa-print-quote" : "nsa-quote-print"} ref={ref}>
      <div className="nsa-doc-header">
        <div className="nsa-doc-title-block">
          <h1>QUOTE</h1>
          <strong>{lh.name}</strong>
          {lh.addressLines.map((line) => (
            <div key={line}>{line}</div>
          ))}
          <div>VAT Registration No. {lh.vatRegistrationNo}</div>
        </div>
        <div className="nsa-doc-contact-block">
          {lh.email && <div>{lh.email}</div>}
          {lh.phone && <div>{lh.phone}</div>}
          {lh.website && <div>{lh.website}</div>}
        </div>
        {isNsa ? (
          <img className="nsa-doc-logo" src={nsaLogo} alt={lh.name} />
        ) : (
          <img className="nsa-doc-logo an-doc-logo" src={anLogo} alt={lh.name} />
        )}
      </div>

      {isNsa ? (
        <div className="nsa-doc-bill-ship nsa-doc-panel">
          <div className="nsa-doc-customer-name">{f.customerName}</div>
          <div className="nsa-doc-bill-ship-cols">
            <div>
              <strong>Bill to</strong>
              <div className="nsa-doc-address">{f.billTo}</div>
            </div>
            <div>
              <strong>Ship to</strong>
              <div className="nsa-doc-address">{f.shipTo}</div>
            </div>
          </div>
          <div className="nsa-doc-meta nsa-doc-meta-panel">
            <div>
              <strong>Quote details</strong>
              <div>Quote no.: {quoteNumber ?? UNASSIGNED}</div>
              <div>Quote date: {formatDateYmd(quoteDate)}</div>
            </div>
            <div className="nsa-doc-meta-vendor">Vendor Number: {f.vendorNumber}</div>
          </div>
        </div>
      ) : (
        <>
          <div className="nsa-doc-bill-ship">
            <div>
              <strong>Bill to</strong>
              <div>{f.customerName || "Unnamed customer"}</div>
              {f.contact && <div>Attn: {f.contact}</div>}
              {f.address && <div className="nsa-doc-address">{f.address}</div>}
              {f.email && <div>{f.email}</div>}
              {f.phone && <div>{f.phone}</div>}
              {f.vatNo && <div>VAT No. {f.vatNo}</div>}
            </div>
            <div>
              <strong>Job</strong>
              <div className="nsa-doc-address">{f.jobDescription || "—"}</div>
            </div>
          </div>
          <div className="nsa-doc-meta">
            <div>
              <strong>Quote details</strong>
              <div>Quote no.: {quoteNumber ?? UNASSIGNED}</div>
              {f.jobRef && <div>Job sheet ref: {f.jobRef}</div>}
              {f.orderNo && <div>Order no.: {f.orderNo}</div>}
              <div>Quote date: {formatDateYmd(quoteDate)}</div>
              {f.eventDate && <div>Event date: {formatDateYmd(f.eventDate)}</div>}
            </div>
          </div>
        </>
      )}

      <table className="nsa-doc-lines">
        <thead>
          <tr>
            <th>Description</th>
            <th>Qty</th>
            <th>Rate</th>
            <th>Amount</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line, i) => (
            <tr key={i}>
              <td>{line.description}</td>
              <td>{line.qty}</td>
              <td>{money(line.rate)}</td>
              <td>{money(line.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="nsa-doc-totals-row">
        <div className="nsa-doc-totals">
          <div>
            <span>Subtotal</span>
            <span>{money(totals.subtotal)}</span>
          </div>
          <div>
            <span>{isNsa ? vatLabel(totals.subtotal) : "VAT @ 15%"}</span>
            <span>{money(totals.vat)}</span>
          </div>
          <div className="nsa-doc-total-row">
            <span>Total</span>
            <span>{money(totals.total)}</span>
          </div>
        </div>
      </div>

      <div className="nsa-doc-footer">
        <div>Accepted date</div>
        <div>Accepted by</div>
      </div>
    </div>
  );
});

const TUSCANY_COMMENT = [
  "This is not a TAX Invoice",
  "Confirmation or acceptance of this quote is subject to stock availability. Prices are valid for 7 days from date of quote.",
];

// Mirrors Tuscany's own quote PDF: boxed, Arial, plain numbers in the table and
// "R148,203.00" (no space) in the totals.
const TuscanyQuoteSheet = forwardRef<HTMLDivElement, QuoteSheetProps>(function TuscanyQuoteSheet(
  { snapshot, quoteNumber, quoteDate },
  ref,
) {
  const { letterhead: lh, fields: f, lines, totals } = snapshot;
  return (
    <div className="nsa-quote-print tq" ref={ref}>
      <div className="tq-top">
        <div>
          <div className="tq-company">{lh.name}</div>
          <div className="tq-addresses">
            <div>
              {lh.addressLines.map((line) => (
                <div key={line}>{line}</div>
              ))}
            </div>
            <div>
              {(lh.secondAddressLines ?? []).map((line) => (
                <div key={line}>{line}</div>
              ))}
            </div>
          </div>
          <dl className="tq-details">
            {lh.regNo && (
              <>
                <dt>Reg no:</dt>
                <dd>{lh.regNo}</dd>
              </>
            )}
            <dt>VAT No:</dt>
            <dd>{lh.vatRegistrationNo}</dd>
            <dt>Phone:</dt>
            <dd>{lh.phone}</dd>
            <dt>E-mail:</dt>
            <dd>{lh.email}</dd>
          </dl>
        </div>
        <div className="tq-quote-block">
          <div className="tq-title">Quotation</div>
          <div className="tq-kv tq-ruled">
            <span>Quote No:</span>
            <span>{quoteNumber ?? UNASSIGNED}</span>
          </div>
          <div className="tq-kv tq-ruled">
            <span>Date</span>
            <span>{formatDateDmy(quoteDate)}</span>
          </div>
          <div className="tq-comments-label">Comments:</div>
          {TUSCANY_COMMENT.map((text) => (
            <p key={text} className="tq-comment">
              {text}
            </p>
          ))}
        </div>
      </div>

      <div className="tq-customer">
        <div className="tq-customer-company">
          <span>Company:</span>
          <div className="tq-center">
            <div>{f.customerName}</div>
            <div className="nsa-doc-address">{f.address}</div>
          </div>
        </div>
        <div className="tq-rep">
          <div className="tq-kv tq-ruled tq-rep-row">
            <span>Your Tuscany Rep:</span>
            <span>{f.rep}</span>
          </div>
          <div className="tq-kv tq-rep-row">
            <span>Rep Contact No:</span>
            <span>{f.repPhone}</span>
          </div>
        </div>
      </div>

      <div className="tq-vendor">
        <div>
          <div className="tq-kv-left">
            <span>Vendor No.</span>
            <span>{f.vendorNo}</span>
          </div>
          <div className="tq-kv-left">
            <span>Cust VAT No:</span>
            <span>{f.custVatNo}</span>
          </div>
        </div>
        <div className="tq-kv tq-rep-row">
          <span>Rep Contact email:</span>
          <span>{f.repEmail}</span>
        </div>
      </div>

      <table className="tq-lines">
        <thead>
          <tr>
            <th>Line</th>
            <th>Description</th>
            <th>Qty</th>
            <th>Rate</th>
            <th>Total</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line, i) => (
            <tr key={i}>
              <td>{i + 1}</td>
              <td>{line.description}</td>
              <td className="tq-num">{line.qty}</td>
              <td className="tq-num">{grouped(line.rate)}</td>
              <td className="tq-num">{grouped(line.total)}</td>
            </tr>
          ))}
          {/* Keeps the column rules running down to the totals, as on Tuscany's PDF. */}
          <tr style={{ height: `${Math.max(40, 420 - lines.length * 22)}px` }}>
            <td />
            <td />
            <td />
            <td />
            <td />
          </tr>
        </tbody>
      </table>

      <div className="tq-summary">
        <div className="tq-vat-summary">VAT Summary</div>
        <div className="tq-totals">
          <div>
            <strong>Subtotal</strong>
            <span>R{grouped(totals.subtotal)}</span>
          </div>
          <div>
            <strong>VAT Total</strong>
            <span>R{grouped(totals.vat)}</span>
          </div>
          <div className="tq-grand">
            <span>Total</span>
            <span>R{grouped(totals.total)}</span>
          </div>
        </div>
      </div>
    </div>
  );
});
