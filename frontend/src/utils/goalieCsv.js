import * as XLSX from 'xlsx';

/** The columns the import uses. DaySmart's goalie report has these and more; the rest are ignored. */
const COLUMNS = { firstName: 'First Name', lastName: 'Last Name', email: 'Email', phoneNumber: 'Phone' };

const plain = (text) => String(text ?? '').trim();

/**
 * Reads a goalie list, either DaySmart's report as it comes or a sheet made by hand.
 * incomplete is for rows with something in them but no name or no email, which can't be imported.
 */
export function readGoalieCsv(text) {
    // raw: a phone number or a date stays the way it was written.
    const book = XLSX.read(text, { type: 'string', raw: true });
    const [headers = [], ...rows] = XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1, blankrows: false, defval: '' });
    const names = headers.map(h => plain(h).toLowerCase());
    const at = Object.fromEntries(Object.entries(COLUMNS).map(([field, name]) => [field, names.indexOf(name.toLowerCase())]));
    const missing = Object.keys(COLUMNS).filter(field => at[field] < 0).map(field => COLUMNS[field]);
    if (missing.length > 0) {
        throw new Error(`That file has no ${missing.join(' or ')} column. The first row needs First Name, Last Name, Email and Phone.`);
    }

    const goalies = [], incomplete = [];
    for (const row of rows) {
        const goalie = Object.fromEntries(Object.entries(at).map(([field, i]) => [field, plain(row[i])]));
        if (goalie.email && goalie.firstName && goalie.lastName) goalies.push({ ...goalie, skillRating: 5 });
        else if (goalie.email || goalie.firstName || goalie.lastName) incomplete.push(goalie);
    }
    return { goalies, incomplete };
}
