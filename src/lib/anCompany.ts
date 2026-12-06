import type { CompanyName } from "../types";

import anLogo from "../assets/an-logo.jpeg";

// Letterhead for the AN/Tuscany job sheet Quote/Invoice. African Nomad's
// address and VAT number are its own (supplied 2026-12-06); Tuscany SA's are
// still placeholders that print "TODO" as a reminder. Email/phone are
// optional and simply left off the document when not set.
export interface CompanyDetails {
  name: string;
  addressLines: string[];
  vatRegistrationNo: string;
  email?: string;
  phone?: string;
  website?: string;
  logoSrc?: string;
  bankName?: string;
  bankAccountType?: string;
  bankAccountNumber?: string;
  bankBranchCode?: string;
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
    name: "Tuscany SA",
    ...placeholder(),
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
