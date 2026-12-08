(() => {
    const byId = id => document.getElementById(id);
    const status = byId('report-status');
    const refresh = byId('report-refresh');
    const lapChoice = byId('report-lap');
    const distance = byId('report-distance');
    const map = byId('report-map');
    const ctx = map.getContext('2d');
    const inspection = byId('report-inspection');
    let report;

    function renderInspection() {
        const lap = report?.laps.find(item => item.lapNumber === Number(lapChoice.value));
        const center = Number(distance.value);
        ctx.clearRect(0, 0, map.width, map.height);
        map.hidden = !lap;
        if (!lap) {
            inspection.textContent = 'Complete a lap with live telemetry to inspect the inputs.';
            return;
        }
        const circuit = (report.trackPoints.length > 1 ? report.trackPoints : lap.points)
            .filter(point => Number.isFinite(point.x) && Number.isFinite(point.z));
        const windowPoints = lap.points.filter(point => Math.abs(point.d - center) <= 75);
        const selected = windowPoints.reduce((best, point) =>
            !best || Math.abs(point.d - center) < Math.abs(best.d - center) ? point : best, null);
        if (circuit.length > 1) {
            const xs = circuit.map(point => point.x);
            const zs = circuit.map(point => point.z);
            const left = Math.min(...xs);
            const top = Math.min(...zs);
            const width = Math.max(...xs) - left;
            const height = Math.max(...zs) - top;
            const scale = Math.min((map.width - 36) / Math.max(1, width), (map.height - 36) / Math.max(1, height));
            const x = point => (map.width - width * scale) / 2 + (point.x - left) * scale;
            const y = point => (map.height - height * scale) / 2 + (point.z - top) * scale;
            ctx.beginPath();
            circuit.forEach((point, i) => i ? ctx.lineTo(x(point), y(point)) : ctx.moveTo(x(point), y(point)));
            ctx.lineWidth = 3;
            ctx.strokeStyle = '#94a3b8';
            ctx.stroke();
            if (selected && Number.isFinite(selected.x) && Number.isFinite(selected.z)) {
                ctx.beginPath();
                ctx.arc(x(selected), y(selected), 6, 0, Math.PI * 2);
                ctx.fillStyle = '#ffd100';
                ctx.fill();
            }
        }
        if (!selected) {
            inspection.textContent = 'No input samples near this distance.';
            return;
        }
        const minimum = windowPoints.reduce((best, point) => point.speed < best.speed ? point : best);
        const afterMinimum = windowPoints.filter(point => point.d >= minimum.d);
        const release = afterMinimum.find(point => point.brake <= 5);
        const pickup = afterMinimum.find(point => point.throttle >= 20);
        inspection.textContent = [
            `${Math.round(selected.d)} m · ${selected.speed} km/h · Brake ${selected.brake}% · Throttle ${selected.throttle}%`,
            `Within ±75 m: minimum ${minimum.speed} km/h · Brake ≤5% ${release ? `at ${Math.round(release.d)} m` : '—'} · Throttle ≥20% ${pickup ? `at ${Math.round(pickup.d)} m` : '—'}`
        ].join('\n');
    }

    function selectLap(resetDistance) {
        const lap = report?.laps.find(item => item.lapNumber === Number(lapChoice.value));
        distance.disabled = !lap;
        distance.max = lap ? Math.ceil(Math.max(...lap.points.map(point => point.d))) : 1;
        if (resetDistance) distance.value = lap ? Math.round(lap.points[0].d) : 0;
        renderInspection();
    }

    async function loadReport() {
        if (refresh.disabled) return;
        refresh.disabled = true;
        status.textContent = 'Loading report…';
        try {
            const response = await fetch('/api/driving-report');
            if (!response.ok) throw new Error('Report request failed');
            report = await response.json();
            status.textContent = report.track || 'Waiting for session telemetry';
            byId('report-valid').textContent = report.validLaps;
            const seconds = ms => ms === null ? '—' : `${(ms / 1000).toFixed(3)} s`;
            byId('report-median').textContent = seconds(report.median);
            byId('report-spread').textContent = seconds(report.spread);
            const selectedLap = lapChoice.value;
            lapChoice.replaceChildren(...report.laps.map(lap => new Option(`Lap ${lap.lapNumber}`, lap.lapNumber)));
            lapChoice.disabled = !report.laps.length;
            if (report.laps.some(lap => String(lap.lapNumber) === selectedLap)) lapChoice.value = selectedLap;
            const wheelLaps = report.laps.filter(lap => lap.hasWheelData).length;
            byId('report-lock-status').textContent = wheelLaps
                ? `${wheelLaps} recent lap(s) with wheel-speed data. ${report.lockupZones.length ? 'Select an area to inspect it.' : 'No area repeated on two laps.'}`
                : 'Wheel-speed telemetry is needed to estimate lockups.';
            byId('report-lockups').replaceChildren(...report.lockupZones.map(zone => {
                const button = document.createElement('button');
                button.className = 'nav-btn';
                button.type = 'button';
                button.textContent = `${zone.start}–${zone.start + 50} m · ${zone.laps.length} laps`;
                button.addEventListener('click', () => {
                    const lap = report.laps.find(item => zone.laps.includes(item.lapNumber));
                    lapChoice.value = lap.lapNumber;
                    selectLap(false);
                    distance.value = zone.start + 25;
                    renderInspection();
                });
                return button;
            }));
            selectLap(lapChoice.value !== selectedLap);
        } catch {
            status.textContent = 'Report unavailable. Open the dashboard through the Node server and try again.';
        } finally {
            refresh.disabled = false;
        }
    }

    refresh.addEventListener('click', loadReport);
    lapChoice.addEventListener('change', () => selectLap(true));
    distance.addEventListener('input', renderInspection);
    document.addEventListener('driving-report-open', loadReport);
})();
