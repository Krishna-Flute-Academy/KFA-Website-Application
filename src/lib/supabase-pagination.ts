/**
 * Fetches all matching rows from a Supabase query by paging in fixed-size chunks
 * via `.range(from, to)`, avoiding PostgREST's default 1,000-row silent truncation.
 *
 * Callers should include a deterministic `.order('id', { ascending: true })` on
 * the query inside `fetchPage` so rows are never skipped or duplicated across pages.
 */
export async function fetchAllSupabaseRows<T = any>(
    fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>,
    pageSize = 1000
): Promise<{ data: T[]; error: any }> {
    const allRows: T[] = [];
    let from = 0;

    while (true) {
        const to = from + pageSize - 1;
        const { data, error } = await fetchPage(from, to);
        if (error) {
            return { data: allRows, error };
        }

        const batch = data || [];
        allRows.push(...batch);

        if (batch.length < pageSize) {
            break;
        }

        from += pageSize;
    }

    return { data: allRows, error: null };
}
