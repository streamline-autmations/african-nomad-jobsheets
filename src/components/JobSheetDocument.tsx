import { useRef, useState } from "react";
import { DocumentOverlay } from "./DocumentOverlay";
import { QuotePreview } from "./QuotePreview";
import { getCompanyDetails } from "../lib/anCompany";
import { downloadElementAsPdf } from "../lib/pdfDownload";
import type { JobSheet } from "../types";
import { errorMessage } from "../lib/errors";
import type { QuoteCustomerDefaults, QuoteType } from "../lib/clientQuote";

interface JobSheetDocumentProps {
  job: JobSheet;
  companyName: string;
  /** Bill-to address of the linked QuickBooks customer, used to prefill the customer details. */
  customerAddress?: string;
  /** Which client quote to show while the job isn't invoiced yet. */
  quoteType: QuoteType;
  /** Linked QuickBooks customer details used to prefill the quote. */
  customer?: QuoteCustomerDefaults;
  onClose: () => void;
}

const CUSTOMER_FIELDS = [
  ["name", "Customer / company"],
  ["contact", "Contact person"],
  ["address", "Address"],
  ["email", "Email"],
  ["phone", "Phone"],
  ["vatNo", "Customer VAT no."],
  ["orderNo", "Order / PO no."],
] as const;

type CustomerDetails = Record<(typeof CUSTOMER_FIELDS)[number][0], string>;

function formatMoney(value: number): string {
  return `R ${value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

// Until the job is invoiced this is one of the numbered client quotes (see
// QuotePreview); once invoiced it is the invoice below, unchanged.
export function JobSheetDocument({ quoteType, customer, ...props }: JobSheetDocumentProps) {
  if (!props.job.qbdInvoiceTxnId) {
    return <QuotePreview quoteType={quoteType} job={props.job} customer={customer} onClose={props.onClose} />;
  }
  return <JobSheetInvoiceDocument {...props} />;
}

// Client-facing Quote/Invoice for an AN Job Sheet — shares the NSA Quote
// document's print layout/CSS (.nsa-quote-print etc. are generic despite the
// name) so "Print / Save as PDF" behaves identically across both document
// types in the app.
function JobSheetInvoiceDocument({
  job,
  companyName,
  customerAddress = "",
  onClose,
}: Omit<JobSheetDocumentProps, "quoteType" | "customer">) {
  const printRef = useRef<HTMLDivElement>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  // shortcut: typed details live only while this preview is open (not saved to the job sheet); add columns if they need to persist.
  // Only typed fields are kept; the rest follow the latest job/QuickBooks data (it may still be syncing).
  const [edits, setEdits] = useState<Partial<CustomerDetails>>({});
  const customer: CustomerDetails = {
    name: job.customerNameRaw,
    contact: "",
    address: customerAddress,
    email: "",
    phone: "",
    vatNo: "",
    orderNo: "",
    ...edits,
  };

  const isInvoiced = Boolean(job.qbdInvoiceTxnId);
  const company = getCompanyDetails(companyName);
  const title = isInvoiced ? "INVOICE" : "QUOTE";
  const date = isInvoiced ? job.syncedAt ?? job.createdAt : job.createdAt;

  async function handleDownload() {
    if (!printRef.current) return;
    setDownloadError(null);
    setDownloading(true);
    try {
      const safeCustomer = (customer.name || "customer").replace(/[^a-z0-9]+/gi, "-");
      await downloadElementAsPdf(
        printRef.current,
        `${title === "INVOICE" ? "Invoice" : "Quote"}-${safeCustomer}-${job.id.slice(0, 8)}.pdf`,
      );
    } catch (err) {
      setDownloadError(errorMessage(err));
    } finally {
      setDownloading(false);
    }
  }

  return (
    <DocumentOverlay>
      <div className="nsa-doc-toolbar no-print">
        <button type="button" className="btn-secondary" onClick={onClose}>
          Close
        </button>
        {downloadError && <span className="banner banner-error">{downloadError}</span>}
        <button type="button" className="btn-secondary" disabled={downloading} onClick={handleDownload}>
          {downloading ? "Downloading…" : "Download PDF"}
        </button>
        <button type="button" className="btn-primary" onClick={() => window.print()}>
          Print / Save as PDF
        </button>
      </div>

      <details className="doc-customer-panel no-print" open>
        <summary>Customer details (shown in "Bill to")</summary>
        <div className="form-grid">
          {CUSTOMER_FIELDS.map(([key, label]) => (
            <label key={key} className="field">
              <span>{label}</span>
              {key === "address" ? (
                <textarea
                  rows={3}
                  value={customer.address}
                  onChange={(e) => setEdits({ ...edits, address: e.target.value })}
                />
              ) : (
                <input
                  type={key === "email" ? "email" : key === "phone" ? "tel" : "text"}
                  value={customer[key]}
                  onChange={(e) => setEdits({ ...edits, [key]: e.target.value })}
                />
              )}
            </label>
          ))}
        </div>
      </details>

      <div className="nsa-quote-print" ref={printRef}>
        <div className="nsa-doc-header">
          <div className="nsa-doc-title-block">
            <h1>{title}</h1>
            <strong>{company.name}</strong>
            {company.addressLines.map((line) => (
              <div key={line}>{line}</div>
            ))}
            <div>VAT Registration No. {company.vatRegistrationNo}</div>
          </div>
          <div className="nsa-doc-contact-block">
            {company.email && <div>{company.email}</div>}
            {company.phone && <div>{company.phone}</div>}
            {company.website && <div>{company.website}</div>}
          </div>
          {company.logoSrc && <img className="nsa-doc-logo an-doc-logo" src={company.logoSrc} alt={company.name} />}
        </div>

        <div className="nsa-doc-bill-ship">
          <div>
            <strong>Bill to</strong>
            <div>{customer.name || "Unnamed customer"}</div>
            {customer.contact && <div>Attn: {customer.contact}</div>}
            {customer.address && <div className="nsa-doc-address">{customer.address}</div>}
            {customer.email && <div>{customer.email}</div>}
            {customer.phone && <div>{customer.phone}</div>}
            {customer.vatNo && <div>VAT No. {customer.vatNo}</div>}
          </div>
          <div>
            <strong>Job</strong>
            <div className="nsa-doc-address">{job.jobDescription || "—"}</div>
          </div>
        </div>

        <div className="nsa-doc-meta">
          <div>
            <strong>{isInvoiced ? "Invoice details" : "Quote details"}</strong>
            <div>Job sheet ref: {job.id.slice(0, 8)}</div>
            {customer.orderNo && <div>Order no.: {customer.orderNo}</div>}
            <div>{isInvoiced ? "Invoice date" : "Quote date"}: {date ? new Date(date).toLocaleDateString("en-ZA") : ""}</div>
            {job.eventDate && <div>Event date: {new Date(job.eventDate).toLocaleDateString("en-ZA")}</div>}
          </div>
        </div>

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
            {job.clientLines.map((line) => (
              <tr key={line.id}>
                <td>{line.description}</td>
                <td>{line.qty}</td>
                <td>{formatMoney(line.unitCost)}</td>
                <td>{formatMoney(line.lineTotal)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="nsa-doc-totals-row">
          {isInvoiced && (
            <div className="nsa-doc-banking">
              {company.bankName ? (
                <>
                  <div>{company.bankName}</div>
                  <div>Type: {company.bankAccountType}</div>
                  <div>Acc nr: {company.bankAccountNumber}</div>
                  <div>Branch code: {company.bankBranchCode}</div>
                </>
              ) : (
                <div>Banking details to be confirmed.</div>
              )}
            </div>
          )}

          <div className="nsa-doc-totals">
            {/* No discount row: Sibanye's 2.5% is a cost AN carries, not a
                reduction of what the client is billed. Matches the real NSA
                paperwork, which prints subtotal -> VAT -> total and nothing
                else. See feeCalculations.SIBANYE_REBATE_RATE. */}
            <div>
              <span>Subtotal</span>
              <span>{formatMoney(job.clientSubtotal)}</span>
            </div>
            <div>
              <span>VAT @ 15%</span>
              <span>{formatMoney(job.vatAmount)}</span>
            </div>
            <div className="nsa-doc-total-row">
              <span>Total</span>
              <span>{formatMoney(job.clientTotal)}</span>
            </div>
          </div>
        </div>

        {!isInvoiced && (
          <div className="nsa-doc-footer">
            <div>Accepted date</div>
            <div>Accepted by</div>
          </div>
        )}
      </div>
    </DocumentOverlay>
  );
}
