/**
 * Business details shown on every legal page.
 *
 * Anything left as an empty string is simply hidden on the pages, so the site can go live
 * before these are known. Fill them in as soon as you have them: Indian law (IT Rules 2021,
 * Consumer Protection (E-Commerce) Rules 2020) expects a named Grievance Officer and a
 * postal address to be shown.
 */
export const LEGAL = {
    /** Legal name of the person or company that runs Glysmork, e.g. "Dishant Maithani" or "Glysmork Technologies Pvt. Ltd." */
    operatorName: '',
    /** Full postal address in India, e.g. "12 MG Road, Dehradun, Uttarakhand 248001, India" */
    address: '',
    /** Grievance Officer (IT Rules 2021). Can be the owner. */
    grievanceOfficerName: '',
    grievanceOfficerDesignation: 'Grievance Officer',
    /** Prefer an address on your own domain, e.g. grievance@glysmork.com */
    grievanceEmail: 'glysmork@gmail.com',
    supportEmail: 'glysmork@gmail.com',
    privacyEmail: 'glysmork@gmail.com',
    /** Optional phone number; leave empty to hide */
    phone: '',
    lastUpdated: 'December 23, 2026',
    siteUrl: 'https://www.glysmork.com',
};

/** Who runs Glysmork, for sentences: the legal name if set, otherwise "Glysmork". */
export function operator(): string {
    return LEGAL.operatorName || 'Glysmork';
}

/** "Name, Address" (or just the name) for sentences. */
export function operatorWithAddress(): string {
    return [operator(), LEGAL.address].filter(Boolean).join(', ');
}

/** "Name, Grievance Officer" or just "Grievance Officer". */
export function grievanceOfficer(): string {
    return [LEGAL.grievanceOfficerName, LEGAL.grievanceOfficerDesignation].filter(Boolean).join(', ');
}
