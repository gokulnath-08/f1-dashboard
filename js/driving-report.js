(() => {
    const byId = id => document.getElementById(id);
    const status = byId('report-status');
    const refresh = byId('report-refresh');
    const lapChoice = byId('report-lap');
    const distance = byId('report-distance');
    const map = byId('report-map');
    const ctx = map.getContext('2d');
    const inspection = byId('report-inspection');
    const play = byId('replay-play');
    const timeline = byId('replay-time');
    const jump = byId('replay-jump');
    const clock = byId('replay-clock');
    const inputs = byId('replay-inputs');
    let report;
    let replayTimer = null;
    let startedAt = 0;
    let replayPoint = null;

    function selectedLap() {
        return report?.laps.find(item => item.lapNumber === Number(lapChoice.value));
    }

    function stopReplay() {
        clearInterval(replayTimer);
        replayTimer = null;
        play.textContent = 'Play';
    }

    function seek(time) {
        const lap = selectedLap();
        if (!lap) return;
        timeline.value = time;
        const current = Number(timeline.value);
        const index = lap.points.findIndex(point => point.t >= current);
        const next = index < 0 ? lap.points.at(-1) : lap.points[index];
        const prior = lap.points[index - 1];
        replayPoint = prior && current - prior.t < next.t - current ? prior : next;
        distance.value = replayPoint.d;
        const elapsed = replayPoint.t / 1000;
        clock.textContent = `${Math.floor(elapsed / 60)}:${(elapsed % 60).toFixed(1).padStart(4, '0')}`;
        inputs.textContent = `${replayPoint.speed} km/h · Gear ${replayPoint.gear ?? '—'} · Brake ${replayPoint.brake}% · Throttle ${replayPoint.throttle}%`;
        renderInspection();
    }

    function setupReplay(lap) {
        play.disabled = timeline.disabled = jump.disabled = !lap;
        replayPoint = null;
        if (!lap) {
            jump.replaceChildren();
            inputs.textContent = '';
            clock.textContent = '0:00.0';
            return;
        }
        timeline.min = lap.points[0].t;
        timeline.max = lap.points.at(-1).t;
        timeline.step = 1;
        const options = [new Option('Choose a point', ''), new Option('Lap start', lap.points[0].t)];
        lap.sectors.forEach((time, index) => {
            if (time >= Number(timeline.min) && time <= Number(timeline.max)) {
                options.push(new Option(`Sector ${index + 2}`, time));
            }
        });
        lap.lockups.forEach((meters, index) => {
            const point = lap.points.reduce((closest, item) =>
                Math.abs(item.d - meters) < Math.abs(closest.d - meters) ? item : closest);
            options.push(new Option(`Suspected lockup ${index + 1} · ${Math.round(meters)} m`, point.t));
        });
        jump.replaceChildren(...options);
        seek(Number(timeline.min));
    }

    function renderInspection() {
        const lap = selectedLap();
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
        const selected = replayPoint || windowPoints.reduce((best, point) =>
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
            for (const zone of report.lockupZones) {
                const zoneLap = report.laps.find(item => zone.laps.includes(item.lapNumber));
                const marker = zoneLap.points.find(point => point.d >= zone.start && point.d < zone.start + 50);
                if (!Number.isFinite(marker?.x) || !Number.isFinite(marker?.z)) continue;
                ctx.beginPath();
                ctx.arc(x(marker), y(marker), 5, 0, Math.PI * 2);
                ctx.fillStyle = '#ff6454';
                ctx.fill();
            }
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
        const lap = selectedLap();
        stopReplay();
        distance.disabled = !lap;
        distance.max = lap ? Math.ceil(Math.max(...lap.points.map(point => point.d))) : 1;
        const previousDistance = Number(distance.value);
        setupReplay(lap);
        if (lap && !resetDistance) {
            const point = lap.points.reduce((closest, item) =>
                Math.abs(item.d - previousDistance) < Math.abs(closest.d - previousDistance) ? item : closest);
            seek(point.t);
        }
        if (!lap) renderInspection();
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
                    selectLap(true);
                    const lock = lap.lockups.find(meters => meters >= zone.start && meters < zone.start + 50);
                    const point = lap.points.reduce((closest, item) =>
                        Math.abs(item.d - lock) < Math.abs(closest.d - lock) ? item : closest);
                    seek(point.t);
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
    distance.addEventListener('input', () => {
        const lap = selectedLap();
        if (!lap) return;
        stopReplay();
        const target = Number(distance.value);
        const point = lap.points.reduce((closest, item) =>
            Math.abs(item.d - target) < Math.abs(closest.d - target) ? item : closest);
        seek(point.t);
    });
    timeline.addEventListener('input', () => {
        stopReplay();
        seek(Number(timeline.value));
    });
    jump.addEventListener('change', () => {
        if (!jump.value) return;
        stopReplay();
        seek(Number(jump.value));
        jump.value = '';
    });
    play.addEventListener('click', () => {
        if (replayTimer !== null) {
            stopReplay();
            return;
        }
        if (Number(timeline.value) >= Number(timeline.max)) seek(Number(timeline.min));
        startedAt = performance.now() - Number(timeline.value);
        play.textContent = 'Pause';
        replayTimer = setInterval(() => {
            const time = performance.now() - startedAt;
            const end = Number(timeline.max);
            seek(Math.round(Math.min(time, end)));
            if (time < end) return;
            const lap = selectedLap();
            const nextLap = report.laps.find(item => item.lapNumber === lap.lapNumber + 1);
            if (!nextLap) {
                stopReplay();
                return;
            }
            lapChoice.value = nextLap.lapNumber;
            setupReplay(nextLap);
            startedAt = performance.now() - Number(timeline.min);
        }, 100);
    });
    document.addEventListener('driving-report-open', loadReport);
    document.addEventListener('driving-report-close', stopReplay);
})();
