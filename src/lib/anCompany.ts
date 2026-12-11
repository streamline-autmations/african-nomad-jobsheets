import type { CompanyName } from "../types";

import anLogo from "../assets/an-logo.jpeg";

// Letterhead for the AN/Tuscany job sheet Quote/Invoice. African Nomad's
// details supplied 2026-12-06; Tuscany's match its own quote PDF (2026-12-09).
// Email/phone are optional and simply left off the document when not set.
export interface CompanyDetails {
  name: string;
  addressLines: string[];
  /** A second address printed beside the first (Tuscany's Johannesburg branch). */
  secondAddressLines?: string[];
  regNo?: string;
  vatRegistrationNo: string;
  email?: string;
  phone?: string;
  website?: string;
  logoSrc?: string;
  bankName?: string;
  bankAccountType?: string;
  bankAccountNumber?: string;
  bankBranchCode?: string;
  /** Default "Your rep" block on the quote; editable per quote. */
  rep?: { name: string; phone: string; email: string };
}

function placeholder() {
  return {
    addressLines: ["TODO: real registered address"],
    vatRegistrationNo: "TODO",
    email: "TODO@example.com",
    phone: "TODO",
  };
}

export const AN_COMPANIES: Record<string, CompanyDetails> = {
  "African Nomad": {
    name: "African Nomad Pty Ltd",
    addressLines: ["38 Donald Rd", "Glen Donald", "Three Rivers", "1929"],
    vatRegistrationNo: "4210262269",
    email: "sales@africannomad.co.za",
    phone: "+27 78 054 1311",
    website: "africannomad.co.za",
    logoSrc: anLogo,
  },
  "Tuscany SA": {
    name: "Tuscany Distributors (Pty) Ltd",
    addressLines: ["54 Burn street", "Rustenburg", "0299"],
    secondAddressLines: ["8 Regina Street", "Unigray", "Johannesburg", "2197"],
    regNo: "2022/302976/07",
    vatRegistrationNo: "4670305426",
    email: "admin@tuscany-sa.co.za",
    phone: "0827780246",
    rep: { name: "Saroj Africa", phone: "0827780246", email: "admin@tuscany-sa.co.za" },
  },
};

export function getCompanyDetails(companyName: CompanyName | string): CompanyDetails {
  return (
    AN_COMPANIES[companyName] ?? {
      name: companyName,
      ...placeholder(),
    }
  );
}
