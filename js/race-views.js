(() => {
    const byId = id => document.getElementById(id);
    const loss = byId('strategy-loss');
    const showMap = byId('glance-show-map');
    const map = byId('glance-map');
    const context = map.getContext('2d');
    let latest;
    let lastFrameAt = 0;
    let activeView;
    let circuit;
    let trackId;

    function write(id, value) {
        const element = byId(id);
        if (element.textContent !== value) element.textContent = value;
    }

    function estimateRejoin(data, seconds) {
        const grid = (data.leaderboard || []).filter(car => car.driverStatus === 2)
            .sort((a, b) => a.pos - b.pos);
        const player = grid.find(car => car.carIndex === data.playerIndex);
        if (!player || grid.length < 2 || player.pitStatus > 0) return null;
        const leader = grid[0];
        const length = data.session.trackLength;
        const pace = leader.bestLapMs > 0 ? leader.bestLapMs / 1000 : 80;
        const gap = car => {
            if (car.pos === 1) return 0;
            if (/^\+\d+(?:\.\d+)?$/.test(car.gapLead)) return Number(car.gapLead);
            if (!/LAPS?$/.test(car.gapLead) || !(length > 0) ||
                !(leader.lapNum > 0 && car.lapNum > 0) ||
                !Number.isFinite(leader.lapDistance) || !Number.isFinite(car.lapDistance)) return null;
            return Math.max(0, (leader.lapNum - car.lapNum + (leader.lapDistance - car.lapDistance) / length) * pace);
        };
        const playerGap = gap(player);
        if (playerGap === null) return null;
        const target = playerGap + seconds;
        let position = player.pos;
        let ahead = null;
        let behind = null;
        for (const car of grid) {
            if (car === player) continue;
            const time = gap(car);
            if (time === null) return null;
            if (car.pos < player.pos || time <= target) {
                if (car.pos > player.pos) position++;
                const difference = Math.max(0, target - time);
                ahead = ahead === null ? difference : Math.min(ahead, difference);
            } else {
                const difference = time - target;
                behind = behind === null ? difference : Math.min(behind, difference);
            }
        }
        return { position, ahead, behind, traffic: Math.min(ahead ?? Infinity, behind ?? Infinity) <= 2 };
    }

    function renderMap(data) {
        map.hidden = !showMap.checked || !circuit || !data;
        byId('glance-map-status').hidden = !showMap.checked || !map.hidden;
        write('glance-map-status', data ? 'Waiting for a circuit map.' : 'Waiting for live telemetry.');
        if (map.hidden || !context) return;
        const { points, x, y } = circuit;
        context.clearRect(0, 0, map.width, map.height);
        context.beginPath();
        points.forEach((point, i) => i ? context.lineTo(x(point), y(point)) : context.moveTo(x(point), y(point)));
        context.strokeStyle = '#8291a8';
        context.lineWidth = 3;
        context.stroke();
        for (const [i, car] of (data.allCars || []).entries()) {
            if (!Number.isFinite(car?.x) || !Number.isFinite(car?.z) || (car.x === 0 && car.z === 0)) continue;
            context.beginPath();
            context.arc(x(car), y(car), i === data.playerIndex ? 6 : 3, 0, Math.PI * 2);
            context.fillStyle = i === data.playerIndex ? '#ffd100' : '#d8e0ec';
            context.fill();
        }
    }

    function render() {
        if (activeView !== 'tab-strategy' && activeView !== 'tab-glance') return;
        const data = latest?.isGameActive && Date.now() - lastFrameAt < 3000 ? latest : null;
        const race = data?.session.isRaceOrSprint;
        const fuel = race && data.fuel?.tankKg > 0 && Number.isFinite(data.fuel.remainingLapsDelta)
            ? `${data.fuel.remainingLapsDelta >= 0 ? '+' : ''}${data.fuel.remainingLapsDelta.toFixed(2)} laps` : '—';
        const control = data?.session.sc && data.session.sc !== 'Clear' ? data.session.sc : data?.car?.flag;
        const delta = data?.lap.liveDeltaToRecord;
        if (activeView === 'tab-glance') {
            write('glance-status', data ? data.session.trackName : 'Waiting for live telemetry.');
            write('glance-delta', data?.lap.ghostLapTimeMs > 0 && data.lap.currentMs > 0 && Number.isFinite(delta)
                ? `${delta >= 0 ? '+' : ''}${(delta / 1000).toFixed(3)} s` : '—');
            write('glance-ahead', data && data.lap.driverAheadCarIndex >= 0 ? data.lap.gapFront : '—');
            write('glance-behind', data && data.lap.driverBehindCarIndex >= 0 ? data.lap.gapBehind : '—');
            write('glance-flag', control || '—');
            write('glance-fuel', fuel);
            renderMap(data);
            return;
        }

        const seconds = loss.valueAsNumber;
        const configured = Number.isFinite(seconds) && seconds >= 3 && seconds <= 90;
        const estimate = race && configured ? estimateRejoin(data, seconds) : null;
        write('strategy-status', !data ? 'Waiting for live race timing.'
            : !race ? 'Pit rejoin estimates are available during races and sprints.'
            : !configured ? 'Enter a pit time loss between 3 and 90 seconds.'
            : !estimate ? 'Waiting for comparable gaps across the active field.'
            : 'Estimate from current race gaps. Other stops and pace changes may affect rejoin.');
        const formatGap = time => time == null ? '—' : `${time.toFixed(1)} s`;
        write('strategy-position', estimate ? `P${estimate.position}` : '—');
        write('strategy-ahead', formatGap(estimate?.ahead));
        write('strategy-behind', formatGap(estimate?.behind));
        write('strategy-traffic', estimate ? (estimate.traffic ? 'Likely' : 'Clear') : '—');
        write('strategy-tyres', data?.car ? `${data.car.compound} · ${data.car.tyreAge} laps` : '—');
        write('strategy-fuel', fuel);
        write('strategy-weather', data?.session.weather || '—');
        write('strategy-control', control || '—');
    }

    window.f1RaceViews = {
        currentTelemetry() {
            return latest?.isGameActive && Date.now() - lastFrameAt < 3000 ? latest : null;
        },
        pitRejoin(data) {
            const seconds = loss.valueAsNumber;
            return data.session.isRaceOrSprint && Number.isFinite(seconds) && seconds >= 3 && seconds <= 90
                ? estimateRejoin(data, seconds) : null;
        },
        onTelemetry(data) {
            latest = data;
            lastFrameAt = Date.now();
            if (data.session.trackId !== trackId) {
                trackId = data.session.trackId;
                circuit = null;
            }
            if (data.trackPoints?.length > 1) {
                const points = data.trackPoints.filter(point => Number.isFinite(point.x) && Number.isFinite(point.z));
                if (points.length < 2) return;
                const xs = points.map(point => point.x);
                const zs = points.map(point => point.z);
                const left = Math.min(...xs);
                const top = Math.min(...zs);
                const width = Math.max(...xs) - left;
                const height = Math.max(...zs) - top;
                const scale = Math.min((map.width - 24) / Math.max(1, width), (map.height - 24) / Math.max(1, height));
                circuit = {
                    points,
                    x: point => (map.width - width * scale) / 2 + (point.x - left) * scale,
                    y: point => (map.height - height * scale) / 2 + (point.z - top) * scale
                };
            }
        },
        onViewChange(tabId) {
            activeView = tabId;
            if (tabId === 'tab-glance') history.replaceState(null, '', '#glance');
            else if (location.hash === '#glance') history.replaceState(null, '', location.pathname + location.search);
            render();
        }
    };
    loss.addEventListener('input', render);
    showMap.addEventListener('change', render);
    setInterval(render, 250);
    if (location.hash === '#glance') document.querySelector('[data-tab="tab-glance"]').click();
})();
