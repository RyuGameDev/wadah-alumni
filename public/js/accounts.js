const AdminAccounts = {
  mount(section, accounts) {
    const escape = App.escapeHtml;
    const roles = { siswa: 'Siswa', alumni: 'Alumni', admin: 'Admin' };
    const statuses = { pending: 'Menunggu', approved: 'Aktif', rejected: 'Ditolak' };
    const pending = accounts.filter(a => a.status_verifikasi === 'pending').length;
    section.innerHTML = `
      <div class="table-card-header">
        <div>
          <h3 id="accounts-title">Kelola akun</h3>
          <p>${accounts.length} akun · ${pending} menunggu pemeriksaan</p>
        </div>
        <button type="button" class="btn btn-primary btn-sm" data-create>+ Tambah akun</button>
      </div>
      <div class="account-filters">
        <input class="form-control" type="search" placeholder="Cari nama, email, atau NISN" aria-label="Cari akun">
        <select class="form-select" aria-label="Jenis akun" name="role">
          <option value="">Semua jenis akun</option>
          <option value="siswa">Siswa</option><option value="alumni">Alumni</option><option value="admin">Admin</option>
        </select>
        <select class="form-select" aria-label="Status akun" name="status">
          <option value="">Semua status</option>
          <option value="pending">Menunggu</option><option value="approved">Aktif</option><option value="rejected">Ditolak</option>
        </select>
      </div>
      <div class="table-responsive" tabindex="0" role="region" aria-label="Daftar akun sekolah">
        <table class="table-custom" aria-labelledby="accounts-title">
          <thead><tr><th>Nama dan email</th><th>Jenis dan NISN</th><th>Telepon</th><th>Status</th><th>Tindakan</th></tr></thead>
          <tbody></tbody>
        </table>
      </div>
      <div class="history-controls">
        <span role="status"></span>
        <div>
          <button class="btn btn-outline btn-sm" data-prev>Sebelumnya</button>
          <button class="btn btn-outline btn-sm" data-next>Berikutnya</button>
        </div>
      </div>`;
    const search = section.querySelector('input');
    const role = section.querySelector('[name=role]');
    const status = section.querySelector('[name=status]');
    const prev = section.querySelector('[data-prev]');
    const next = section.querySelector('[data-next]');
    const pageSize = 10;
    let page = 0;

    function render() {
      const query = search.value.toLowerCase().trim();
      const filtered = accounts.filter(a => (!role.value || role.value === a.role)
        && (!status.value || status.value === a.status_verifikasi)
        && [a.nama_lengkap, a.email, a.nisn].some(v => (v || '').toLowerCase().includes(query)));
      const start = page * pageSize;
      const rows = filtered.slice(start, start + pageSize);
      section.querySelector('tbody').innerHTML = rows.map(a => {
        const isAlumni = a.role === 'alumni';
        const isSelf = a._id === App.state.user?._id;
        const origin = { sekolah: 'Sekolah', mandiri: 'Mandiri' }[a.asal_pendaftaran] || '';
        const details = [a.nisn, a.tahun_lulus, a.jurusan].filter(Boolean).map(escape).join(' · ');
        return `<tr data-id="${escape(a._id)}">
          <td><strong>${escape(a.nama_lengkap)}${isSelf ? ' (Anda)' : ''}</strong><small>${escape(a.email)}</small></td>
          <td>${roles[a.role]}<small>${details}</small>${isAlumni ? `<small>${escape(a.status_saat_ini)}</small>` : ''}</td>
          <td>${escape(a.no_telepon || '—')}</td>
          <td><span class="admin-badge badge-${escape(a.status_verifikasi)}">${statuses[a.status_verifikasi]}</span><small>${origin}</small></td>
          <td><div class="account-actions">
            ${isAlumni && a.status_verifikasi !== 'approved' ? '<button class="btn btn-navy btn-sm" data-action="approved">Setujui</button>' : ''}
            ${isAlumni && a.status_verifikasi !== 'rejected' ? '<button class="btn btn-outline btn-sm" data-action="rejected">Tolak</button>' : ''}
            <button class="btn btn-outline btn-sm" data-action="edit">Edit</button>
            ${isSelf ? '' : '<button class="btn btn-sm account-delete" data-action="delete">Hapus</button>'}
          </div></td>
        </tr>`;
      }).join('') || '<tr><td colspan="5">Tidak ada akun yang sesuai.</td></tr>';
      prev.disabled = page === 0;
      next.disabled = start + pageSize >= filtered.length;
      section.querySelector('.history-controls div').hidden = filtered.length <= pageSize;
      section.querySelector('[role=status]').textContent = rows.length
        ? `${start + 1}–${start + rows.length} dari ${filtered.length} akun` : '0 akun';
    }

    section.oninput = () => { page = 0; render(); };
    prev.onclick = () => { page--; render(); };
    next.onclick = () => { page++; render(); };
    section.querySelector('[data-create]').onclick = () => this.openForm();
    section.querySelector('tbody').onclick = async event => {
      const button = event.target.closest('[data-action]');
      if (!button) return;
      const account = accounts.find(a => a._id === button.closest('tr').dataset.id);
      const action = button.dataset.action;
      if (action === 'edit') return this.openForm(account);
      const name = account.nama_lengkap;
      if (action === 'delete') {
        const detail = account.role === 'alumni' ? ' beserta jawaban tracer' : '';
        if (!confirm(`Hapus akun ${name}${detail}? Tindakan ini tidak dapat dibatalkan.`)) return;
      } else if (action === 'rejected' && !confirm(`Tolak akses alumni untuk ${name}?`)) return;
      button.disabled = true;
      try {
        const response = action === 'delete'
          ? await App.apiRequest('/api/admin/accounts/' + account._id, { method: 'DELETE' })
          : await App.apiRequest(`/api/admin/alumni/${account._id}/verify`, {
            method: 'PUT', body: JSON.stringify({ status_verifikasi: action }),
          });
        App.showToast(response.message, 'success');
        if (section.isConnected) await Router.renderAdmin(document.getElementById('main-content'));
      } catch (error) {
        App.showToast(error.message, 'error');
      } finally {
        button.disabled = false;
      }
    };
    render();
  },

  openForm(account = {}) {
    const editing = Boolean(account._id);
    const escape = App.escapeHtml;
    App.openModal(`
      <div class="modal-header">
        <h3 class="modal-title">${editing ? 'Edit akun' : 'Tambah akun sekolah'}</h3>
        <button type="button" class="modal-close-btn" aria-label="Tutup" onclick="App.closeModal()">&times;</button>
      </div>
      <form id="account-form">
        <div class="modal-body account-fields">
          <label>Jenis akun
            <select class="form-select" name="role">
              <option value="siswa">Siswa</option><option value="alumni">Alumni</option><option value="admin">Admin</option>
            </select>
          </label>
          <label>Nama lengkap<input class="form-control" name="nama_lengkap" maxlength="255" required value="${escape(account.nama_lengkap)}"></label>
          <label>Email<input type="email" class="form-control" name="email" maxlength="254" required value="${escape(account.email)}"></label>
          <label>Nomor telepon<input type="tel" class="form-control" name="no_telepon" maxlength="50" value="${escape(account.no_telepon)}"></label>
          <label>NISN<input class="form-control" name="nisn" inputmode="numeric" pattern="[0-9]{10}" placeholder="10 digit" value="${escape(account.nisn)}"></label>
          <label>Jurusan<input class="form-control" name="jurusan" maxlength="150" value="${escape(account.jurusan)}"></label>
          <label>Tahun lulus<input type="number" class="form-control" name="tahun_lulus" min="1900" max="${new Date().getFullYear()}" value="${escape(account.tahun_lulus)}"></label>
          <label>${editing ? 'Sandi baru' : 'Sandi awal'}
            <input type="password" class="form-control" name="password" autocomplete="new-password" ${editing ? '' : 'required'}>
          </label>
          <p data-note></p><p role="alert"></p>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-outline btn-sm" onclick="App.closeModal()">Batal</button>
          <button type="submit" class="btn btn-navy btn-sm">${editing ? 'Simpan perubahan' : 'Buat akun'}</button>
        </div>
      </form>`);
    const form = document.getElementById('account-form');
    const fields = form.elements;
    const role = fields.namedItem('role');
    role.value = account.role || 'siswa';
    if (editing) {
      role.disabled = account.role !== 'siswa';
      if (!role.disabled) role.querySelector('[value=admin]').remove();
    }
    role.onchange = () => {
      const isAdmin = role.value === 'admin';
      const isAlumni = role.value === 'alumni';
      for (const key of ['nisn', 'jurusan', 'tahun_lulus']) {
        const field = fields.namedItem(key);
        field.disabled = isAdmin || (key === 'tahun_lulus' && !isAlumni);
        field.closest('label').hidden = field.disabled;
        field.required = !field.disabled && key !== 'jurusan';
      }
      fields.password.minLength = isAdmin ? 8 : 6;
      fields.password.placeholder = `Minimal ${fields.password.minLength} karakter`;
      form.querySelector('[data-note]').textContent = editing
        ? 'Kosongkan sandi jika tidak diubah. Mengganti sandi akan mengakhiri sesi akun ini.'
        : 'Akun yang dibuat sekolah langsung aktif tanpa menunggu verifikasi.';
      if (isAlumni && account.role === 'siswa') form.querySelector('[data-note]').textContent =
        'Setelah disimpan, siswa ini akan masuk ke direktori alumni dan perlu masuk kembali.';
    };
    role.onchange();
    form.onsubmit = async event => {
      event.preventDefault();
      const button = form.querySelector('[type=submit]');
      button.disabled = true;
      const body = Object.fromEntries(new FormData(form));
      try {
        const url = '/api/admin/accounts' + (editing ? '/' + account._id : '');
        const result = await App.apiRequest(url, { method: editing ? 'PUT' : 'POST', body: JSON.stringify(body) });
        App.closeModal();
        if (account._id === App.state.user?._id && editing) {
          if (body.password) {
            App.logout();
            App.openLoginModal();
            return;
          }
          const { user } = await App.apiRequest('/api/auth/me');
          App.saveAuth(App.state.token, user);
        }
        App.showToast(result.message, 'success');
        if (Router.getHash().route === 'admin') await Router.renderAdmin(document.getElementById('main-content'));
      } catch (error) {
        form.querySelector('[role=alert]').textContent = error.message;
      } finally {
        button.disabled = false;
      }
    };
  },
};
