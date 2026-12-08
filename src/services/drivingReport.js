const gameState = require('../state/gameState');

const recentLaps = new Map();

function recordDrivingLap(lapNumber, trace) {
    const points = [];
    for (const point of trace) {
        if (!Number.isFinite(point.d) || point.d < 0 || !Number.isFinite(point.t) || point.t < 0) continue;
        while (points.length && points.at(-1).t >= point.t) points.pop();
        points.push(point);
    }
    if (points.length < 2) return;

    const lockups = [];
    let previousMask = 0;
    for (const point of points) {
        const mask = point.lockMask || 0;
        if (mask && !previousMask) lockups.push(point.d);
        previousMask = mask;
    }

    const stride = Math.ceil(points.length / 600);
    recentLaps.set(lapNumber, {
        lapNumber,
        lockups,
        hasWheelData: points.some(point => point.lockMask !== null && point.lockMask !== undefined),
        points: points.filter((point, index) => index % stride === 0 || index === points.length - 1)
            .map(({ d, t, x, z, speed, throttle, brake, gear, steer }) => ({ d, t, x, z, speed, throttle, brake, gear, steer }))
    });
    if (recentLaps.size > 12) recentLaps.delete(recentLaps.keys().next().value);
}

function getDrivingReport() {
    const { state, allLapHistories } = gameState;
    const history = allLapHistories[state.playerIndex] || [];
    const times = history.filter(lap => lap?.validFlags & 1).map(lap => lap.lapTime)
        .filter(time => Number.isFinite(time) && time > 0).sort((a, b) => a - b);
    const middle = Math.floor(times.length / 2);
    const median = times.length ? (times[middle] + times[Math.floor((times.length - 1) / 2)]) / 2 : null;
    const zones = new Map();
    for (const lap of recentLaps.values()) {
        for (const distance of lap.lockups) {
            const start = Math.floor(distance / 50) * 50;
            if (!zones.has(start)) zones.set(start, new Set());
            zones.get(start).add(lap.lapNumber);
        }
    }
    return {
        track: state.session.trackName,
        validLaps: times.length,
        median,
        spread: times.length >= 2 ? times.at(-1) - times[0] : null,
        trackPoints: state.trackPoints || [],
        laps: [...recentLaps.values()].reverse().map(lap => {
            const timing = history[lap.lapNumber - 1];
            const sectors = [];
            if (timing?.s1 > 0) {
                sectors.push(timing.s1);
                if (timing.s2 > 0) sectors.push(timing.s1 + timing.s2);
            }
            return { ...lap, sectors };
        }),
        lockupZones: [...zones].filter(([, laps]) => laps.size >= 2)
            .map(([start, laps]) => ({ start, laps: [...laps] }))
            .sort((a, b) => b.laps.length - a.laps.length || a.start - b.start)
    };
}

module.exports = { recordDrivingLap, getDrivingReport, resetDrivingReport: () => recentLaps.clear() };
