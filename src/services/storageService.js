const fs = require('fs');
const path = require('path');
const { trackMapsDir, lapTimeDir, telemetryDir, setupsDir, sessionTelemetryDir } = require('../config');
const { trackMap } = require('../config/constants');
const gameState = require('../state/gameState');
const { formatMsExport, formatSectorMs } = require('../utils/formatters');

/**
 * Scans telemetry, laptime records, track maps, and session telemetry to return a complete list of all available circuits.
 */
function getAvailableTelemetryTracks() {
    const { allTimeFastest } = gameState;
    let trackMapList = new Map();

    // Helper to get or init circuit entry
    function getOrCreate(trackId) {
        const id = parseInt(trackId, 10);
        if (!trackMapList.has(id)) {
            const name = (typeof trackMap !== 'undefined' && trackMap[id]) ? trackMap[id] : `Track ${id}`;
            const record = allTimeFastest[id] || null;
            trackMapList.set(id, {
                id: id,
                name: name,
                file: `telemetry_${id}.json`,
                url: `/telemetry/telemetry_${id}.json`,
                sizeBytes: 0,
                points: 0,
                lapTimeMs: record ? record.time : null,
                driver: record ? record.driver : 'Unknown',
                hasTelemetry: false,
                hasLaptime: false,
                hasTrackMap: false
            });
        }
        return trackMapList.get(id);
    }

    // 1. Scan telemetry directory
    try {
        if (fs.existsSync(telemetryDir)) {
            const files = fs.readdirSync(telemetryDir);
            for (const file of files) {
                const match = file.match(/^telemetry_(\d+)\.json$/i);
                if (match) {
                    const trackId = parseInt(match[1], 10);
                    const item = getOrCreate(trackId);
                    const filePath = path.join(telemetryDir, file);
                    try {
                        const stat = fs.statSync(filePath);
                        item.sizeBytes = stat.size;
                        const content = JSON.parse(fs.readFileSync(filePath, 'utf8'));
                        if (Array.isArray(content) && content.length > 0) {
                            item.points = content.length;
                            item.hasTelemetry = true;
                            if (!item.lapTimeMs && content[content.length - 1].t > 0) {
                                item.lapTimeMs = content[content.length - 1].t;
                            }
                        }
                    } catch (e) { }
                }
            }
        }
    } catch (e) {
        console.error('⚠️ [Telemetry Tracks Error]:', e.message);
    }

    // 2. Scan laptime directory
    try {
        if (fs.existsSync(lapTimeDir)) {
            const files = fs.readdirSync(lapTimeDir);
            for (const file of files) {
                const match = file.match(/^fastest_(\d+)\.json$/i);
                if (match) {
                    const trackId = parseInt(match[1], 10);
                    const item = getOrCreate(trackId);
                    item.hasLaptime = true;
                    item.laptimeUrl = `/laptime/${file}`;
                    if (!item.lapTimeMs) {
                        try {
                            const raw = JSON.parse(fs.readFileSync(path.join(lapTimeDir, file), 'utf8'));
                            const pts = Array.isArray(raw) ? raw : (raw.telemetry || []);
                            if (pts.length > 0 && pts[pts.length - 1].t > 0) {
                                item.lapTimeMs = pts[pts.length - 1].t;
                            }
                        } catch (e) { }
                    }
                }
            }
        }
    } catch (e) { }

    // 3. Scan track_maps directory
    try {
        if (fs.existsSync(trackMapsDir)) {
            const files = fs.readdirSync(trackMapsDir);
            for (const file of files) {
                const match = file.match(/^track_(\d+)\.json$/i);
                if (match) {
                    const trackId = parseInt(match[1], 10);
                    const item = getOrCreate(trackId);
                    item.hasTrackMap = true;
                    item.trackMapUrl = `/track_maps/${file}`;
                }
            }
        }
    } catch (e) { }

    // 4. Incorporate all records from allTimeFastest
    for (const [tIdStr, rec] of Object.entries(allTimeFastest)) {
        const item = getOrCreate(tIdStr);
        if (rec) {
            item.lapTimeMs = rec.time || item.lapTimeMs;
            item.driver = rec.driver || item.driver;
            if (rec.hasTelemetry) item.hasTelemetry = true;
        }
    }

    const tracks = Array.from(trackMapList.values());
    tracks.sort((a, b) => a.name.localeCompare(b.name));
    return tracks;
}

/**
 * Normalizes and enriches a car setup object so that all 25+ parameters used
 * in the 7 Car Setup tab cards are present, structured, and dual-formatted (raw numbers + formatted strings).
 */
function getFullCarSetupObject(rawSetup, baseFuel = 0, fuelCapacity = 110, fuelMix = 'Standard', fuelLaps = 0, nextFrontWing = null) {
    const raw = rawSetup || {};

    const wingF = Number.isFinite(raw.wingF) ? raw.wingF : (raw.m_frontWing ?? 0);
    const wingR = Number.isFinite(raw.wingR) ? raw.wingR : (raw.m_rearWing ?? 0);
    const totalAero = (wingF + wingR) || 1;
    const aeroBiasVal = Number(((wingF / totalAero) * 100).toFixed(1));

    const diffOn = Number.isFinite(raw.diffOn) ? raw.diffOn : (raw.m_onThrottle ?? 50);
    const diffOff = Number.isFinite(raw.diffOff) ? raw.diffOff : (raw.m_offThrottle ?? 50);
    const engineBraking = Number.isFinite(raw.engineBraking) ? raw.engineBraking : (raw.m_engineBraking ?? 100);

    const camberF = Number(Number.isFinite(raw.camberF) ? raw.camberF : (raw.m_frontCamber ?? 0));
    const camberR = Number(Number.isFinite(raw.camberR) ? raw.camberR : (raw.m_rearCamber ?? 0));
    const toeF = Number(Number.isFinite(raw.toeF) ? raw.toeF : (raw.m_frontToe ?? 0));
    const toeR = Number(Number.isFinite(raw.toeR) ? raw.toeR : (raw.m_rearToe ?? 0));

    const suspF = Number.isFinite(raw.suspF) ? raw.suspF : (raw.m_frontSuspension ?? 0);
    const suspR = Number.isFinite(raw.suspR) ? raw.suspR : (raw.m_rearSuspension ?? 0);
    const arbF = Number.isFinite(raw.arbF) ? raw.arbF : (raw.m_frontAntiRollBar ?? 0);
    const arbR = Number.isFinite(raw.arbR) ? raw.arbR : (raw.m_rearAntiRollBar ?? 0);
    const heightF = Number.isFinite(raw.heightF) ? raw.heightF : (raw.m_frontSuspensionHeight ?? 0);
    const heightR = Number.isFinite(raw.heightR) ? raw.heightR : (raw.m_rearSuspensionHeight ?? 0);

    const bPressure = Number.isFinite(raw.bPressure) ? raw.bPressure : (raw.m_brakePressure ?? 100);
    const bBias = Number.isFinite(raw.bBias) ? raw.bBias : (raw.m_brakeBias ?? 50);

    const pressFLeft = Number(Number.isFinite(raw.pressFLeft) ? raw.pressFLeft : (raw.m_frontLeftTyrePressure ?? 0));
    const pressFRight = Number(Number.isFinite(raw.pressFRight) ? raw.pressFRight : (raw.m_frontRightTyrePressure ?? 0));
    const pressRLeft = Number(Number.isFinite(raw.pressRLeft) ? raw.pressRLeft : (raw.m_rearLeftTyrePressure ?? 0));
    const pressRRight = Number(Number.isFinite(raw.pressRRight) ? raw.pressRRight : (raw.m_rearRightTyrePressure ?? 0));

    const ballast = Number.isFinite(raw.ballast) ? raw.ballast : (raw.m_ballast ?? 0);
    const fuelVal = Number(Number.isFinite(raw.fuel) ? raw.fuel : (raw.m_fuelLoad ?? baseFuel ?? 0));
    const fuelLapsVal = Number(Number.isFinite(raw.fuelLaps) ? raw.fuelLaps : (fuelLaps ?? 0));
    const fuelCapVal = Number(Number.isFinite(raw.fuelCapacity) ? raw.fuelCapacity : (fuelCapacity ?? 110));
    const fuelMixVal = raw.fuelMix || fuelMix || 'Standard';
    const nextWingVal = (raw.nextFrontWingValue !== undefined && raw.nextFrontWingValue !== null)
        ? raw.nextFrontWingValue
        : (nextFrontWing !== null ? nextFrontWing : null);

    const fuelLapsSign = fuelLapsVal >= 0 ? '+' : '';

    return {
        // Tab Card 1: Aerodynamics
        wingF,
        wingR,
        aeroBiasPercent: aeroBiasVal,
        aeroBiasFormatted: `${aeroBiasVal}% Front`,

        // Tab Card 2: Transmission & Diff
        diffOn,
        diffOnFormatted: `${diffOn}%`,
        diffOff,
        diffOffFormatted: `${diffOff}%`,
        engineBraking,
        engineBrakingFormatted: `${engineBraking}%`,

        // Tab Card 3: Suspension Geometry
        camberF,
        camberFFormatted: `${camberF.toFixed(2)}°`,
        camberR,
        camberRFormatted: `${camberR.toFixed(2)}°`,
        toeF,
        toeFFormatted: `${toeF.toFixed(2)}°`,
        toeR,
        toeRFormatted: `${toeR.toFixed(2)}°`,

        // Tab Card 4: Suspension & Heights
        suspF,
        suspR,
        suspensionFormatted: `${suspF} / ${suspR}`,
        arbF,
        arbR,
        antiRollBarsFormatted: `${arbF} / ${arbR}`,
        heightF,
        heightR,
        rideHeightFormatted: `${heightF} / ${heightR}`,

        // Tab Card 5: Brakes & Bias
        bBias,
        bBiasFormatted: `${bBias}%`,
        bPressure,
        bPressureFormatted: `${bPressure}%`,

        // Tab Card 6: Cold Setup Pressures
        pressFLeft,
        pressFLeftFormatted: `${pressFLeft.toFixed(1)} psi`,
        pressFRight,
        pressFRightFormatted: `${pressFRight.toFixed(1)} psi`,
        pressRLeft,
        pressRLeftFormatted: `${pressRLeft.toFixed(1)} psi`,
        pressRRight,
        pressRRightFormatted: `${pressRRight.toFixed(1)} psi`,

        // Tab Card 7: Fuel & Ballast
        fuel: Number(fuelVal.toFixed(2)),
        fuelFormatted: `${fuelVal.toFixed(2)} kg`,
        fuelLaps: Number(fuelLapsVal.toFixed(2)),
        fuelLapsFormatted: `${fuelLapsSign}${fuelLapsVal.toFixed(2)} Laps`,
        fuelCapacity: fuelCapVal,
        fuelMix: fuelMixVal,
        ballast,
        ballastFormatted: `${ballast} kg`,
        nextFrontWingValue: nextWingVal,

        // Grouped structured view representing all 7 Setup Cards in the Car Setup tab
        categories: {
            aerodynamics: {
                frontWingAero: wingF,
                rearWingAero: wingR,
                aeroBiasPercent: aeroBiasVal,
                aeroBiasFormatted: `${aeroBiasVal}% Front`
            },
            transmissionAndDiff: {
                differentialOnThrottle: diffOn,
                differentialOnThrottleFormatted: `${diffOn}%`,
                differentialOffThrottle: diffOff,
                differentialOffThrottleFormatted: `${diffOff}%`,
                engineBraking: engineBraking,
                engineBrakingFormatted: `${engineBraking}%`
            },
            suspensionGeometry: {
                frontCamberDeg: camberF,
                frontCamberFormatted: `${camberF.toFixed(2)}°`,
                rearCamberDeg: camberR,
                rearCamberFormatted: `${camberR.toFixed(2)}°`,
                frontToeDeg: toeF,
                frontToeFormatted: `${toeF.toFixed(2)}°`,
                rearToeDeg: toeR,
                rearToeFormatted: `${toeR.toFixed(2)}°`
            },
            suspensionAndHeights: {
                frontSuspension: suspF,
                rearSuspension: suspR,
                frontAntiRollBar: arbF,
                rearAntiRollBar: arbR,
                frontRideHeight: heightF,
                rearRideHeight: heightR
            },
            brakesAndBias: {
                brakeBiasPercent: bBias,
                brakeBiasFormatted: `${bBias}%`,
                brakePressurePercent: bPressure,
                brakePressureFormatted: `${bPressure}%`
            },
            coldSetupPressuresPsi: {
                frontLeft: pressFLeft,
                frontRight: pressFRight,
                rearLeft: pressRLeft,
                rearRight: pressRRight
            },
            fuelAndBallast: {
                fuelMassKg: Number(fuelVal.toFixed(2)),
                fuelRemainingLaps: Number(fuelLapsVal.toFixed(2)),
                fuelCapacityKg: fuelCapVal,
                fuelMix: fuelMixVal,
                ballastKg: ballast,
                nextFrontWingValue: nextWingVal
            }
        }
    };
}

/**
 * Resolves the full car setup for a specific driver and lap number.
 * Checks:
 * 1. Directly attached setup on the raw lap object
 * 2. In-memory gameState.lapSetups (for player) or gameState.carLapSetups (for any driver)
 * 3. On-disk setups file: setups_y{gameYear}_t{trackId}.json
 * 4. Fallback to current live gameState.state.setup
 */
function getLapSetup(carIdx, lapNum, rawLap = null) {
    const { state, lapSetups, carLapSetups, currentGameYear, currentTrackId } = gameState;
    const pIdx = state.playerIndex || 0;
    const isPlayer = (carIdx === pIdx);

    // 1. Check directly attached setup
    if (rawLap && rawLap.setup && typeof rawLap.setup === 'object') {
        return getFullCarSetupObject(rawLap.setup, state.setup.fuel, state.setup.fuelCapacity, state.setup.fuelMix, state.setup.fuelLaps, state.setup.nextFrontWingValue);
    }

    // 2. Check in-memory lap setups
    if (isPlayer && lapSetups && lapSetups[lapNum]) {
        return getFullCarSetupObject(lapSetups[lapNum], state.setup.fuel, state.setup.fuelCapacity, state.setup.fuelMix, state.setup.fuelLaps, state.setup.nextFrontWingValue);
    }
    if (carLapSetups && carLapSetups[carIdx] && carLapSetups[carIdx][lapNum]) {
        return getFullCarSetupObject(carLapSetups[carIdx][lapNum], state.setup.fuel, state.setup.fuelCapacity, state.setup.fuelMix, state.setup.fuelLaps, state.setup.nextFrontWingValue);
    }

    // 3. Check saved on-disk setups for this track (for player car)
    if (isPlayer && currentTrackId !== -1 && setupsDir) {
        try {
            const sPath = path.join(setupsDir, `setups_y${currentGameYear}_t${currentTrackId}.json`);
            if (fs.existsSync(sPath)) {
                const sData = JSON.parse(fs.readFileSync(sPath, 'utf8'));
                if (Array.isArray(sData)) {
                    const found = sData.find(s => s.lapNum === lapNum);
                    if (found && found.setup) {
                        return getFullCarSetupObject(found.setup, state.setup.fuel, state.setup.fuelCapacity, state.setup.fuelMix, state.setup.fuelLaps, state.setup.nextFrontWingValue);
                    }
                }
            }
        } catch (e) { }
    }

    // 4. Fallback to active/live setup snapshot
    return getFullCarSetupObject(state.setup, state.setup.fuel, state.setup.fuelCapacity, state.setup.fuelMix, state.setup.fuelLaps, state.setup.nextFrontWingValue);
}

/**
 * Builds a chronological list of car setups for all laps completed or recorded in the session.
 */
function getSessionSetupsByLap(carIdx = null) {
    const { state, allLapHistories, lapSetups, currentGameYear, currentTrackId } = gameState;
    const targetIdx = carIdx !== null ? carIdx : (state.playerIndex || 0);
    const lapsList = allLapHistories[targetIdx] || [];
    const setupsResult = [];

    // Also load disk setups if available to combine any completed laps
    let diskSetupsMap = new Map();
    if (targetIdx === (state.playerIndex || 0) && currentTrackId !== -1 && setupsDir) {
        try {
            const sPath = path.join(setupsDir, `setups_y${currentGameYear}_t${currentTrackId}.json`);
            if (fs.existsSync(sPath)) {
                const sData = JSON.parse(fs.readFileSync(sPath, 'utf8'));
                if (Array.isArray(sData)) {
                    sData.forEach(s => {
                        if (s.lapNum && s.setup) diskSetupsMap.set(s.lapNum, s);
                    });
                }
            }
        } catch (e) { }
    }

    // Determine the highest lap number available
    const maxLap = Math.max(
        lapsList.length,
        lapSetups ? Object.keys(lapSetups).reduce((m, k) => Math.max(m, parseInt(k, 10) || 0), 0) : 0,
        diskSetupsMap.size > 0 ? Math.max(...Array.from(diskSetupsMap.keys())) : 0,
        1
    );

    for (let lNum = 1; lNum <= maxLap; lNum++) {
        const rawLap = lapsList[lNum - 1] || null;
        const diskEntry = diskSetupsMap.get(lNum);
        const lapTime = rawLap?.lapTime || diskEntry?.time || 0;
        const lapSetup = getLapSetup(targetIdx, lNum, rawLap);

        setupsResult.push({
            lapNumber: lNum,
            lapTimeMs: lapTime,
            lapTimeFormatted: formatMsExport(lapTime),
            setup: lapSetup
        });
    }

    return setupsResult;
}

/**
 * Generates an exhaustive session export in JSON format containing:
 * - Metadata, weather conditions, session settings
 * - Every lap with sector 1, sector 2, sector 3 times and validation flags for all 22 cars
 * - Full car setup of every lap with all 25+ parameters matching the Car Setup tab
 * - Flat lap-by-lap table for easy data science / CSV export
 * - Tyre stint strategies
 * - Full 20Hz telemetry traces (speed, throttle, brake, gears, RPM, DRS, distance, G-forces)
 * - Complete setup, damage, steward offenses, track geometry, and weather forecasts.
 */
function generateSessionExportJson() {
    const {
        state, carDataTracker, allLapHistories, allTyreStints,
        currentSessionUID, currentSessionLinkIdentifier, currentWeekendLinkIdentifier, currentGameYear, currentTrackId,
        carPhysics, fastestLapGhostData, lastLapTelemetry, currentLapTelemetry
    } = gameState;

    const pIdx = state.playerIndex || 0;
    const cleanSessionName = state.session.type || 'Unknown';
    const cleanTrackName = state.session.trackName || 'Unknown';

    // Detailed Lap History with Sector Breakdown per Driver
    const detailedLapsByDriver = {};
    const allLapsFlatTable = [];

    for (let carIdx = 0; carIdx < 22; carIdx++) {
        const driverName = (state.participants && state.participants[carIdx]) ? state.participants[carIdx] : `Car ${carIdx}`;
        const tracker = carDataTracker[carIdx] || {};
        const rawLaps = allLapHistories[carIdx] || [];
        const stints = allTyreStints[carIdx] || [];

        const processedLaps = rawLaps.map((lap, index) => {
            const lapNum = index + 1;
            const validFlags = lap.validFlags !== undefined ? lap.validFlags : 0x0F;
            const isValid = (validFlags & 0x01) !== 0;
            const isValidS1 = (validFlags & 0x02) !== 0;
            const isValidS2 = (validFlags & 0x04) !== 0;
            const isValidS3 = (validFlags & 0x08) !== 0;
            const lapSetup = getLapSetup(carIdx, lapNum, lap);

            const lapObj = {
                lapNumber: lapNum,
                lapTimeMs: lap.lapTime || 0,
                lapTimeFormatted: formatMsExport(lap.lapTime),
                sector1Ms: lap.s1 || 0,
                sector1Formatted: formatSectorMs(lap.s1),
                sector2Ms: lap.s2 || 0,
                sector2Formatted: formatSectorMs(lap.s2),
                sector3Ms: lap.s3 || 0,
                sector3Formatted: formatSectorMs(lap.s3),
                isValidLap: isValid,
                isValidSector1: isValidS1,
                isValidSector2: isValidS2,
                isValidSector3: isValidS3,
                isPersonalBest: tracker.bestLapMs > 0 && lap.lapTime === tracker.bestLapMs,
                isSessionBest: state.session.sessionFastestLapMs > 0 && lap.lapTime === state.session.sessionFastestLapMs,
                setup: lapSetup
            };

            // Add to flat table for analytics
            if (lap.lapTime > 0 || lap.s1 > 0 || lap.s2 > 0 || lap.s3 > 0) {
                allLapsFlatTable.push({
                    carIndex: carIdx,
                    driverName: driverName,
                    teamName: tracker.teamName || 'Unknown',
                    ...lapObj
                });
            }

            return lapObj;
        });

        detailedLapsByDriver[carIdx] = {
            carIndex: carIdx,
            driverName: driverName,
            teamName: tracker.teamName || 'Unknown',
            teamColor: tracker.teamColor || '#FFF',
            currentPosition: tracker.pos || 0,
            totalLapsCompleted: rawLaps.length,
            bestLapMs: tracker.bestLapMs || 0,
            bestLapFormatted: formatMsExport(tracker.bestLapMs),
            bestS1Ms: tracker.bestS1 || 0,
            bestS1Formatted: formatSectorMs(tracker.bestS1),
            bestS2Ms: tracker.bestS2 || 0,
            bestS2Formatted: formatSectorMs(tracker.bestS2),
            bestS3Ms: tracker.bestS3 || 0,
            bestS3Formatted: formatSectorMs(tracker.bestS3),
            // Current car state snapshot for this driver
            currentCarState: {
                tyreCompound: tracker.tyre || 'UNK',
                tyreCompoundColor: tracker.tyreClass || '#808080',
                tyreAge: carIdx === state.playerIndex ? state.car.tyreAge : null,
                penalties: tracker.penalties || 0,
                warnings: tracker.warnings || 0,
                pitStatus: tracker.pitStatus || 0,
                driverStatus: tracker.driverStatus || 0,
                maxSpeedKmh: tracker.maxSpeed || 0,
                // Full tyre wear, temps, pressures only available for player car from UDP
                ...(carIdx === state.playerIndex ? {
                    tyreWear: { fl: state.car.wear.fl, fr: state.car.wear.fr, rl: state.car.wear.rl, rr: state.car.wear.rr },
                    tyreSurfaceTempC: { fl: state.car.surfTemp.fl, fr: state.car.surfTemp.fr, rl: state.car.surfTemp.rl, rr: state.car.surfTemp.rr },
                    tyreInnerTempC: { fl: state.car.inTemp.fl, fr: state.car.inTemp.fr, rl: state.car.inTemp.rl, rr: state.car.inTemp.rr },
                    tyrePressurePsi: { fl: state.car.press.fl, fr: state.car.press.fr, rl: state.car.press.rl, rr: state.car.press.rr },
                    brakeTempC: { fl: state.car.brakeTemp.fl, fr: state.car.brakeTemp.fr, rl: state.car.brakeTemp.rl, rr: state.car.brakeTemp.rr },
                    engineTempC: state.car.engineTemp,
                    ersMode: state.ers.mode,
                    ersBatteryPct: state.ers.battery,
                    fuelMassKg: state.setup.fuel,
                    fuelRemainingLaps: state.setup.fuelLaps,
                    damage: state.damage ? {
                        frontWingDamage: state.damage.m_frontLeftWingDamage ?? state.damage.m_frontWingDamage ?? null,
                        rearWingDamage: state.damage.m_rearWingDamage ?? null,
                        floorDamage: state.damage.m_floorDamage ?? null,
                        diffuserDamage: state.damage.m_diffuserDamage ?? null,
                        sidepodDamage: state.damage.m_sidepodDamage ?? null,
                        drsFault: state.damage.m_drsFault ?? null,
                        ersFault: state.damage.m_ersFault ?? null,
                        gearboxDamage: state.damage.m_gearBoxDamage ?? null,
                        engineDamage: state.damage.m_engineDamage ?? null,
                        engineMGUHWear: state.damage.m_engineMGUHWear ?? null,
                        engineESWear: state.damage.m_engineESWear ?? null,
                        engineCEWear: state.damage.m_engineCEWear ?? null,
                        engineICEWear: state.damage.m_engineICEWear ?? null,
                        engineMGUKWear: state.damage.m_engineMGUKWear ?? null,
                        engineTCWear: state.damage.m_engineTCWear ?? null,
                        tyresWear: state.damage.m_tyresWear ?? null,
                        tyresDamage: state.damage.m_tyresDamage ?? null
                    } : null
                } : {})
            },
            tyreStints: stints,
            laps: processedLaps,
            setupsByLap: getSessionSetupsByLap(carIdx)
        };
    }

    return {
        metadata: {
            title: 'F1 Telemetry Dashboard - Complete Session Data Export',
            exportedAt: new Date().toISOString(),
            exportedTimestamp: Date.now(),
            gameYear: currentGameYear,
            sessionUID: currentSessionUID,
            sessionLinkIdentifier: currentSessionLinkIdentifier,
            weekendLinkIdentifier: currentWeekendLinkIdentifier,
            sessionType: cleanSessionName,
            sessionCategory: state.session.sessionCategory,
            trackId: currentTrackId,
            trackName: cleanTrackName,
            trackLengthMeters: state.session.trackLength,
            raceDistanceMeters: state.session.raceDistance,
            totalLaps: state.session.lapsTotal,
            weather: state.session.weather,
            trackTempCelsius: state.session.trackTemp,
            airTempCelsius: state.session.airTemp,
            pitSpeedLimitKmh: state.session.pitLimit,
            safetyCarStatus: state.session.sc,
            fastestLap: {
                carIndex: state.session.fastestLapCarIndex,
                driver: state.session.sessionFastestDriver || 'None',
                timeMs: state.session.sessionFastestLapMs === Infinity ? 0 : state.session.sessionFastestLapMs,
                timeFormatted: formatMsExport(state.session.sessionFastestLapMs)
            },
            bestSectors: {
                s1Ms: state.session.sessionBestS1 === Infinity ? 0 : state.session.sessionBestS1,
                s1Formatted: formatSectorMs(state.session.sessionBestS1),
                s2Ms: state.session.sessionBestS2 === Infinity ? 0 : state.session.sessionBestS2,
                s2Formatted: formatSectorMs(state.session.sessionBestS2),
                s3Ms: state.session.sessionBestS3 === Infinity ? 0 : state.session.sessionBestS3,
                s3Formatted: formatSectorMs(state.session.sessionBestS3)
            },
            allTimeTrackRecord: {
                driver: state.session.allTimeFastestDriver,
                timeMs: state.session.allTimeFastestLapMs === Infinity ? 0 : state.session.allTimeFastestLapMs,
                timeFormatted: formatMsExport(state.session.allTimeFastestLapMs)
            }
        },
        participants: state.participants || [],
        leaderboard: state.leaderboard || [],
        detailedLapsByDriver: detailedLapsByDriver,
        allLapsFlatTable: allLapsFlatTable,
        tyreStintsByDriver: allTyreStints,
        rawLapHistories: allLapHistories || {},
        setupsByLap: getSessionSetupsByLap(pIdx),
        carSetupsByLap: getSessionSetupsByLap(pIdx),
        player: {
            playerIndex: pIdx,
            driverName: (state.participants && state.participants[pIdx]) ? state.participants[pIdx] : `Player (Car ${pIdx})`,
            lap: state.lap,
            penalties: state.penalties,
            inputs: state.inputs,
            car: state.car,
            setup: getFullCarSetupObject(state.setup, state.setup.fuel, state.setup.fuelCapacity, state.setup.fuelMix, state.setup.fuelLaps, state.setup.nextFrontWingValue),
            setupsByLap: getSessionSetupsByLap(pIdx),
            ers: state.ers,
            damage: state.damage,
            motion: {
                pitch: state.motion.pitch,
                roll: state.motion.roll,
                gLat: state.motion.gLat,
                gLong: state.motion.gLong,
                gVert: state.motion.gVert,
                maxGSeen: state.motion.maxGSeen,
                susp: state.motion.susp,
                gEnvelopeArray: state.motion.gEnvelopeArray,
                gHistory: state.motion.gHistory
            }
        },
        allCarsTracking: carDataTracker,
        physics: carPhysics,
        trackData: {
            trackPoints: state.trackPoints,
            pitLanePoints: state.pitLanePoints,
            startLine: state.startLine,
            sector1: state.sector1,
            sector2: state.sector2,
            customSectorLines: state.customSectorLines
        },
        weatherForecast: state.weatherForecast || [],
        ghostLapTelemetry: fastestLapGhostData || [],
        playerLastLapTelemetry: lastLapTelemetry[pIdx] || [],
        playerCurrentLapTelemetry: currentLapTelemetry[pIdx] || [],
        allCarsCurrentLapTelemetry: currentLapTelemetry,
        allCarsLastLapTelemetry: lastLapTelemetry
    };
}

let lastSnapshotSaveTime = 0;

/**
 * Saves a persistent snapshot of the active session so that resuming a mid-session save
 * or restarting the server immediately restores all lap histories, tyre stints, and best times.
 */
function saveActiveSessionSnapshot(force = false) {
    const now = Date.now();
    if (!force && now - lastSnapshotSaveTime < 2000) return; // Throttle to max once every 2 seconds
    lastSnapshotSaveTime = now;

    const {
        state, carDataTracker, allLapHistories, allTyreStints,
        currentSessionUID, currentSessionLinkIdentifier, currentWeekendLinkIdentifier,
        currentSessionType, currentTrackId, currentGameYear
    } = gameState;

    if (currentTrackId === -1 && (!allLapHistories || Object.keys(allLapHistories).length === 0)) {
        return;
    }

    try {
        if (!fs.existsSync(sessionTelemetryDir)) {
            fs.mkdirSync(sessionTelemetryDir, { recursive: true });
        }

        const snapshot = {
            version: 1,
            savedAt: now,
            sessionUID: currentSessionUID,
            sessionLinkIdentifier: currentSessionLinkIdentifier,
            weekendLinkIdentifier: currentWeekendLinkIdentifier,
            sessionType: currentSessionType,
            trackId: currentTrackId,
            gameYear: currentGameYear,
            sessionFastestLapMs: state.session.sessionFastestLapMs,
            fastestLapCarIndex: state.session.fastestLapCarIndex,
            sessionFastestDriver: state.session.sessionFastestDriver,
            sessionBestS1: state.session.sessionBestS1,
            sessionBestS2: state.session.sessionBestS2,
            sessionBestS3: state.session.sessionBestS3,
            participants: state.participants || [],
            carDataTracker: carDataTracker,
            allLapHistories: allLapHistories,
            allTyreStints: allTyreStints,
            lapSetups: gameState.lapSetups || {},
            fastestLapGhostData: gameState.fastestLapGhostData || []
        };

        const activePath = path.join(sessionTelemetryDir, 'active_session.json');
        fs.writeFileSync(activePath, JSON.stringify(snapshot, null, 2), 'utf8');

        if (currentSessionLinkIdentifier && currentSessionLinkIdentifier !== 0) {
            const linkPath = path.join(sessionTelemetryDir, `session_link_${currentSessionLinkIdentifier}.json`);
            fs.writeFileSync(linkPath, JSON.stringify(snapshot, null, 2), 'utf8');
        }
    } catch (e) {
        console.error('⚠️ [Session Snapshot Save Error]:', e.message);
    }
}

/**
 * Loads a persistent session snapshot when resuming a race from a mid-session save
 * or after the server restarts.
 */
function loadActiveSessionSnapshot(sessionLinkIdentifier, trackId, sessionType) {
    try {
        let snapshotPath = null;

        if (sessionLinkIdentifier && sessionLinkIdentifier !== 0) {
            const linkPath = path.join(sessionTelemetryDir, `session_link_${sessionLinkIdentifier}.json`);
            if (fs.existsSync(linkPath)) {
                snapshotPath = linkPath;
            }
        }

        if (!snapshotPath) {
            const activePath = path.join(sessionTelemetryDir, 'active_session.json');
            if (fs.existsSync(activePath)) {
                snapshotPath = activePath;
            }
        }

        if (!snapshotPath || !fs.existsSync(snapshotPath)) return false;

        const raw = fs.readFileSync(snapshotPath, 'utf8');
        const snap = JSON.parse(raw);
        if (!snap || typeof snap !== 'object') return false;

        // Verify compatibility: only restore an active session when a matching persistent sessionLinkIdentifier is provided
        if (!sessionLinkIdentifier || sessionLinkIdentifier === 0) {
            return false;
        }
        const linkMatches = snap.sessionLinkIdentifier === sessionLinkIdentifier;
        const trackMatches = (trackId === undefined || trackId === -1 || snap.trackId === trackId) &&
            (sessionType === undefined || snap.sessionType === sessionType);

        if (!linkMatches || !trackMatches) {
            return false;
        }

        if (snap.trackId !== undefined && snap.trackId !== -1) {
            gameState.currentTrackId = snap.trackId;
        }
        if (snap.sessionUID) {
            gameState.currentSessionUID = snap.sessionUID;
        }
        if (snap.sessionType) {
            gameState.currentSessionType = snap.sessionType;
        }

        const { state, carDataTracker, allLapHistories, allTyreStints } = gameState;

        // Restore session fastest & best sectors
        if (snap.sessionFastestLapMs && snap.sessionFastestLapMs > 0 && (state.session.sessionFastestLapMs === Infinity || state.session.sessionFastestLapMs === 0 || snap.sessionFastestLapMs < state.session.sessionFastestLapMs)) {
            state.session.sessionFastestLapMs = snap.sessionFastestLapMs;
            state.session.fastestLapCarIndex = snap.fastestLapCarIndex ?? -1;
            state.session.sessionFastestDriver = snap.sessionFastestDriver || 'None';
        }
        if (snap.sessionBestS1 && snap.sessionBestS1 > 0) state.session.sessionBestS1 = snap.sessionBestS1;
        if (snap.sessionBestS2 && snap.sessionBestS2 > 0) state.session.sessionBestS2 = snap.sessionBestS2;
        if (snap.sessionBestS3 && snap.sessionBestS3 > 0) state.session.sessionBestS3 = snap.sessionBestS3;

        // Restore participants if current is empty
        if ((!state.participants || state.participants.length === 0) && Array.isArray(snap.participants) && snap.participants.length > 0) {
            state.participants = snap.participants;
        }

        // Restore car tracking data (best laps, tyres, penalties)
        if (Array.isArray(snap.carDataTracker)) {
            snap.carDataTracker.forEach((savedCar, idx) => {
                if (idx < 22 && savedCar) {
                    const curr = carDataTracker[idx];
                    if (savedCar.bestLapMs > 0 && (curr.bestLapMs === 0 || savedCar.bestLapMs < curr.bestLapMs)) {
                        curr.bestLapMs = savedCar.bestLapMs;
                        curr.bestLapNum = savedCar.bestLapNum || 0;
                    }
                    if (savedCar.bestS1 > 0 && (curr.bestS1 === 0 || savedCar.bestS1 < curr.bestS1)) curr.bestS1 = savedCar.bestS1;
                    if (savedCar.bestS2 > 0 && (curr.bestS2 === 0 || savedCar.bestS2 < curr.bestS2)) curr.bestS2 = savedCar.bestS2;
                    if (savedCar.bestS3 > 0 && (curr.bestS3 === 0 || savedCar.bestS3 < curr.bestS3)) curr.bestS3 = savedCar.bestS3;
                    if (savedCar.tyre && savedCar.tyre !== 'UNK') {
                        curr.tyre = savedCar.tyre;
                        curr.tyreClass = savedCar.tyreClass || '#FFFFFF';
                    }
                    if (savedCar.tyreAge > 0 && curr.tyreAge === 0) curr.tyreAge = savedCar.tyreAge;
                    if (savedCar.numPitStops > 0 && curr.numPitStops === 0) curr.numPitStops = savedCar.numPitStops;
                    if (savedCar.teamName && savedCar.teamName !== 'Unknown') curr.teamName = savedCar.teamName;
                    if (savedCar.teamColor && savedCar.teamColor !== '#FFFFFF') curr.teamColor = savedCar.teamColor;
                }
            });
        }

        // Restore lap histories (merge non-destructively)
        if (snap.allLapHistories && typeof snap.allLapHistories === 'object') {
            Object.entries(snap.allLapHistories).forEach(([carIdxStr, laps]) => {
                const cIdx = parseInt(carIdxStr, 10);
                if (!isNaN(cIdx) && Array.isArray(laps)) {
                    if (!allLapHistories[cIdx]) allLapHistories[cIdx] = [];
                    const curH = allLapHistories[cIdx];
                    laps.forEach((lap, lIdx) => {
                        if (!curH[lIdx] || (curH[lIdx].lapTime === 0 && lap.lapTime > 0)) {
                            curH[lIdx] = { ...lap };
                        }
                    });
                }
            });
        }

        // Restore tyre stints
        if (snap.allTyreStints && typeof snap.allTyreStints === 'object') {
            Object.entries(snap.allTyreStints).forEach(([carIdxStr, stints]) => {
                const cIdx = parseInt(carIdxStr, 10);
                if (!isNaN(cIdx) && Array.isArray(stints) && (!allTyreStints[cIdx] || allTyreStints[cIdx].length === 0)) {
                    allTyreStints[cIdx] = [...stints];
                }
            });
        }

        // Restore lap setups
        if (snap.lapSetups && typeof snap.lapSetups === 'object') {
            if (!gameState.lapSetups) gameState.lapSetups = {};
            Object.entries(snap.lapSetups).forEach(([k, v]) => {
                if (v && typeof v === 'object') {
                    gameState.lapSetups[k] = { ...v };
                }
            });
        }

        // Restore fastestLapGhostData
        if (Array.isArray(snap.fastestLapGhostData) && snap.fastestLapGhostData.length > 20) {
            gameState.fastestLapGhostData = snap.fastestLapGhostData;
        }

        gameState.lapHistoryDirty = true;
        console.log(`💾 [Session Restore] Resumed session snapshot loaded successfully (Track: ${snap.trackId}, LinkId: ${snap.sessionLinkIdentifier})`);
        return true;
    } catch (e) {
        console.error('⚠️ [Session Snapshot Load Error]:', e.message);
        return false;
    }
}

module.exports = {
    getAvailableTelemetryTracks,
    getFullCarSetupObject,
    getLapSetup,
    getSessionSetupsByLap,
    generateSessionExportJson,
    saveActiveSessionSnapshot,
    loadActiveSessionSnapshot
};

