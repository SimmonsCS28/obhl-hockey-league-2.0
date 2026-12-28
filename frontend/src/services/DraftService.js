/**
 * Registration upload: the CSV as DaySmart gives it, or an .xlsx.
 *
 * Deliberately a raw fetch rather than the shared request() client in services/api.js:
 * this is multipart/form-data and request() forces Content-Type: application/json, which
 * strips the multipart boundary and breaks the upload. Every other draft call goes
 * through leagueDraftApi.js.
 */
export const DraftService = {
    importRegistration(file, leagueId) {
        return this.upload(`/api/league/import/registration?leagueId=${leagueId}`, file);
    },

    async upload(url, file) {
        const formData = new FormData();
        formData.append('file', file);

        try {
            const response = await fetch(url, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${localStorage.getItem('token')}`
                },
                body: formData
            });

            if (!response.ok) {
                const body = await response.json().catch(() => ({}));
                throw Object.assign(new Error(body.error || 'The file could not be uploaded.'), { status: response.status });
            }

            return await response.json();
        } catch (error) {
            console.error('Upload error:', error);
            throw error;
        }
    }
};

export default DraftService;
