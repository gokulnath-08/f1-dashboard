(() => {
    const questionList = document.getElementById('engineer-questions');
    const questionLabel = document.getElementById('engineer-question');
    const answer = document.getElementById('engineer-answer');
    const timing = { ahead: [], behind: [] };
    const weatherNames = ['Clear', 'Light Cloud', 'Overcast', 'Light Rain', 'Heavy Rain', 'Storm'];
    const wearLimit = 70;
    let timingSession;
    let lastSample = 0;
    let request = 0;

    function insufficient(reason) {
        return `Insufficient data. ${reason}`;
    }

    function gapValue(text) {
        return /^\+?\d+(?:\.\d+)?s?$/i.test(text) ? Number(String(text).replace(/s$/i, '')) : null;
    }

    function recordTiming(data) {
        const now = Date.now();
        const session = `${data.sessionUID}:${data.session.trackId}:${data.session.type}:${data.playerIndex}`;
        if (session !== timingSession || !data.isGameActive || now - lastSample > 3000 ||
            data.session.gamePaused || data.lap.pitStatus !== 'ON TRACK') {
            timing.ahead.length = timing.behind.length = 0;
            timingSession = session;
            lastSample = 0;
        }
        if (!data.isGameActive || !data.session.isRaceOrSprint || data.session.gamePaused ||
            data.lap.pitStatus !== 'ON TRACK' || now - lastSample < 500) return;
        lastSample = now;
        for (const [side, index, text] of [
            ['ahead', data.lap.driverAheadCarIndex, data.lap.gapFront],
            ['behind', data.lap.driverBehindCarIndex, data.lap.gapBehind]
        ]) {
            const gap = gapValue(text);
            const samples = timing[side];
            if (samples.at(-1)?.index !== index || index < 0 || gap === null) samples.length = 0;
            if (index >= 0 && gap !== null) samples.push({ index, gap, now });
            while (samples.length && now - samples[0].now > 15000) samples.shift();
        }
    }

    function battle(data, side) {
        if (!data.session.isRaceOrSprint) return 'Gap trends are available during races and sprints.';
        const ahead = side === 'ahead';
        const index = ahead ? data.lap.driverAheadCarIndex : data.lap.driverBehindCarIndex;
        const name = ahead ? data.lap.driverAhead : data.lap.driverBehind;
        const gap = gapValue(ahead ? data.lap.gapFront : data.lap.gapBehind);
        if (!(index >= 0)) return data.lap.pos > 0 && data.leaderboard?.some(car => car.carIndex === data.playerIndex)
            ? `No classified car ${side}.` : insufficient('Waiting for live race classification.');
        if (gap === null) return insufficient(`No comparable time gap to ${name || `the car ${side}`}.`);
        const samples = timing[side];
        const first = samples[0];
        const last = samples.at(-1);
        const current = `${name || `Car ${side}`} is ${gap.toFixed(2)} s ${side}.`;
        const close = !ahead && gap < 1 ? ' The gap is inside one second.' : '';
        if (last?.index !== index || last.now - first.now < 8000) {
            return insufficient(`${current}${close} A trend needs 8 seconds of timing against the same car.`);
        }
        const change = gap - first.gap;
        return `${current} ${Math.abs(change) < 0.15 ? 'The gap is steady' : `The gap has ${change < 0 ? 'closed' : 'grown'} by ${Math.abs(change).toFixed(2)} s`} over about ${Math.round((last.now - first.now) / 1000)} s.${close}`;
    }

    function worstTyre(data) {
        if (!data.damage || !data.car?.wear) return null;
        return Object.entries(data.car.wear).filter(([, value]) => Number.isFinite(value))
            .sort((a, b) => b[1] - a[1])[0] || null;
    }

    function fuelMargin(data) {
        return data.session.isRaceOrSprint && data.engineerData?.fuel && Number.isFinite(data.fuel?.remainingLapsDelta)
            ? data.fuel.remainingLapsDelta : null;
    }

    function raceControl(data) {
        const safetyCar = data.session.sc;
        return [data.engineerData?.carStatus && data.car?.flag ? `${data.car.flag} flag` : '',
            safetyCar && safetyCar !== 'Clear' ? safetyCar : ''].filter(Boolean).join(', ');
    }

    function validLaps(data) {
        const player = data.leaderboard?.find(car => car.carIndex === data.playerIndex);
        return (data.allLapHistories?.[data.playerIndex] || player?.lapHistory || [])
            .filter(lap => (lap?.validFlags & 1) && lap.lapTime > 0);
    }

    function median(laps) {
        const times = laps.map(lap => lap.lapTime).sort((a, b) => a - b);
        return (times[Math.floor(times.length / 2)] + times[Math.floor((times.length - 1) / 2)]) / 2;
    }

    function lapTime(ms) {
        return `${Math.floor(ms / 60000)}:${((ms % 60000) / 1000).toFixed(3).padStart(6, '0')}`;
    }

    const questions = [
        ['Where would I rejoin if I box now?', data => {
            const result = window.f1RaceViews.pitRejoin(data);
            if (!data.session.isRaceOrSprint) return 'Pit rejoin estimates are available during races and sprints.';
            if (!result) return insufficient('A rejoin estimate needs a valid pit-loss setting and comparable race gaps in Strategy.');
            const ahead = result.ahead === null ? '' : ` ${result.ahead.toFixed(1)} s to the car ahead.`;
            const behind = result.behind === null ? '' : ` ${result.behind.toFixed(1)} s to the car behind.`;
            return `Estimated P${result.position}.${ahead}${behind} ${result.traffic ? 'Expect traffic within two seconds.' : 'No classified car is predicted within two seconds.'}`;
        }],
        ['Do I have enough fuel to finish?', data => {
            const margin = fuelMargin(data);
            if (!data.session.isRaceOrSprint) return 'Fuel-to-finish estimates are available during races and sprints.';
            if (margin === null) return insufficient('Waiting for the game’s fuel-to-finish estimate.');
            if (margin < 0) return `Estimated deficit of ${Math.abs(margin).toFixed(2)} laps. Save fuel.`;
            return `Estimated surplus of ${margin.toFixed(2)} laps.${margin < 0.3 ? ' The margin is tight. Monitor consumption.' : ''}`;
        }],
        ['How are my tyres?', data => {
            const tyre = worstTyre(data);
            const stint = data.engineerData?.carStatus && data.car?.compound ? `${data.car.compound}, ${data.car.tyreAge} laps old. ` : '';
            return tyre ? `${stint}Most worn is ${tyre[0].toUpperCase()} at ${tyre[1].toFixed(1)}% wear.`
                : insufficient(`${stint}Waiting for tyre wear telemetry.`);
        }],
        ['Should I box now or stay out?', data => {
            if (!data.session.isRaceOrSprint) return 'The pit call is available during races and sprints.';
            const tyre = worstTyre(data);
            if (!tyre) return insufficient('A pit call needs tyre wear telemetry.');
            const rejoin = window.f1RaceViews.pitRejoin(data);
            if (data.session.sc && data.session.sc !== 'Clear') {
                return `${raceControl(data)}. Recheck pit entry and pit-loss assumptions before committing.`;
            }
            if (tyre[1] < wearLimit) return `Stay out on tyre wear. Worst tyre is at ${tyre[1].toFixed(1)}%, below the ${wearLimit}% advisory threshold.`;
            if (!rejoin) return insufficient(`Worst tyre is at ${tyre[1].toFixed(1)}%. A pit call needs a rejoin estimate.`);
            return rejoin.traffic
                ? `Prepare to box. Worst tyre is at ${tyre[1].toFixed(1)}%, with traffic expected near P${rejoin.position}.`
                : `Consider boxing. Worst tyre is at ${tyre[1].toFixed(1)}%, with an estimated clear rejoin near P${rejoin.position}.`;
        }],
        ['Am I catching the car ahead?', data => battle(data, 'ahead')],
        ['Is the car behind catching me?', data => battle(data, 'behind')],
        ['How is my race pace?', data => {
            const laps = validLaps(data);
            if (!laps.length) return insufficient('Complete a valid lap to get a pace update.');
            const recent = laps.slice(-3);
            const pace = median(recent);
            const summary = `Median of your last ${recent.length} valid lap(s) is ${lapTime(pace)}.`;
            if (laps.length < 6) return insufficient(`${summary} A pace trend needs six valid laps.`);
            const change = pace - median(laps.slice(-6, -3));
            return `${summary} ${Math.abs(change) < 100 ? 'Pace is steady.' : `That is ${(Math.abs(change) / 1000).toFixed(2)} s ${change < 0 ? 'quicker' : 'slower'} than the previous three valid laps.`}`;
        }],
        ['Which sector is costing me the most time?', data => {
            const lap = validLaps(data).at(-1);
            const losses = [1, 2, 3].map(sector => ({
                sector,
                actual: lap?.[`s${sector}`],
                reference: Math.min(...(data.leaderboard || [])
                    .map(car => car[`bestS${sector}`]).filter(time => Number.isFinite(time) && time > 0))
            })).filter(split => split.actual > 0 && split.reference > 0 && Number.isFinite(split.reference))
                .map(split => ({ sector: split.sector, loss: split.actual - split.reference }))
                .sort((a, b) => b.loss - a.loss);
            if (losses.length < 3) return insufficient('A sector comparison needs all three splits from a valid lap and session-best reference times.');
            const worst = losses[0];
            return worst.loss > 0
                ? `Sector ${worst.sector} cost the most time on your last valid lap, ${(worst.loss / 1000).toFixed(3)} s off the session best.`
                : 'Your last valid lap matched or beat the available session-best sector times.';
        }],
        ['Where am I locking up?', async () => {
            const response = await fetch('/api/driving-report', { cache: 'no-store' });
            if (!response.ok) return insufficient('The Driving Report is unavailable.');
            const report = await response.json();
            const zone = report.lockupZones?.[0];
            if (zone) return `Most repeated suspected lockup is ${zone.start}–${zone.start + 50} m from the start line, on ${zone.laps.length} laps.`;
            return report.laps?.filter(lap => lap.hasWheelData).length >= 2
                ? 'No suspected lockup area has repeated on two recorded laps.'
                : insufficient('A repeat lockup check needs at least two completed laps with wheel-speed telemetry.');
        }],
        ['Is rain expected soon?', data => {
            const samples = (data.weatherForecast || []).filter(sample =>
                (sample.m_sessionType == null || data.session.sessionTypeRaw == null || sample.m_sessionType === data.session.sessionTypeRaw)
                && Number.isFinite(sample.m_timeOffset) && weatherNames[sample.m_weather])
                .sort((a, b) => a.m_timeOffset - b.m_timeOffset);
            if (!samples.some(sample => sample.m_timeOffset > 0)) return insufficient('The game has not supplied a future forecast for this session.');
            const wetNow = ['Light Rain', 'Heavy Rain', 'Storm'].includes(data.session.weather);
            const next = samples.find(sample => sample.m_timeOffset > 0 && (wetNow ? sample.m_weather < 3 : sample.m_weather >= 3));
            const current = `Current conditions are ${(data.session.weather || 'unknown').toLowerCase()}.`;
            if (!next) return `${current} ${wetNow ? 'Rain remains in the available forecast.' : 'No rain appears in the available forecast.'}`;
            const probability = Number.isFinite(next.m_rainPercentage) ? ` Rain chance ${next.m_rainPercentage}%.` : '';
            return `${current} ${weatherNames[next.m_weather]} forecast in about ${next.m_timeOffset} min.${probability}`;
        }],
        ['What’s my ERS status?', data => {
            const ers = data.ers;
            if (!data.engineerData?.ers || !ers || !Number.isFinite(ers.battery) ||
                !Number.isFinite(ers.deployedLapJoules)) return insufficient('Waiting for ERS battery and deployment telemetry.');
            return `Battery ${ers.battery.toFixed(0)}%, ${ers.mode} deployment. ${(ers.deployedLapJoules / 1e6).toFixed(2)} MJ used this lap.`;
        }],
        ['Any damage or penalties?', data => {
            const damage = data.damage;
            const items = [
                ['front-left wing', damage?.m_frontLeftWingDamage], ['front-right wing', damage?.m_frontRightWingDamage],
                ['rear wing', damage?.m_rearWingDamage], ['floor', damage?.m_floorDamage],
                ['diffuser', damage?.m_diffuserDamage], ['sidepod', damage?.m_sidepodDamage],
                ['gearbox', damage?.m_gearBoxDamage], ['engine', damage?.m_engineDamage]
            ].filter(([, value]) => value > 0).map(([part, value]) => `${part} ${value}%`);
            if (damage?.m_drsFault) items.push('DRS fault');
            if (damage?.m_ersFault) items.push('ERS fault');
            const p = data.engineerData?.penalties ? data.penalties : null;
            const penalties = [p?.timePenalties > 0 ? `${p.timePenalties} s time penalty` : '',
                p?.driveThrough > 0 ? `${p.driveThrough} unserved drive-through` : '',
                p?.stopGo > 0 ? `${p.stopGo} unserved stop-go` : ''].filter(Boolean);
            const details = `${items.length ? `Reported damage: ${items.join(', ')}.` : damage ? 'No damage reported on monitored components.' : 'Damage data unavailable.'} ${penalties.length ? `${penalties.join(', ')}.` : p ? 'No time or unserved penalties reported.' : 'Penalty data unavailable.'}`;
            return damage && p ? details : insufficient(details);
        }],
        ['What’s the race-control status?', data => {
            const limit = data.session.pitLimit;
            const control = raceControl(data);
            const speed = limit > 0 ? ` Pit speed limit is ${limit} km/h.` : '';
            return control ? `${control}.${speed}` : insufficient(`Waiting for flags or Safety Car telemetry.${speed}`);
        }],
        ['Give me a race update.', data => {
            if (!data.session.isRaceOrSprint) return 'A race or sprint is needed for a race update.';
            if (!(data.lap.pos > 0 && data.lap.lapNum > 0 && data.session.lapsTotal > 0)) {
                return insufficient('Waiting for race position and lap count.');
            }
            const margin = fuelMargin(data);
            const tyre = worstTyre(data);
            const ahead = data.lap.driverAheadCarIndex >= 0 ? gapValue(data.lap.gapFront) : null;
            const behind = data.lap.driverBehindCarIndex >= 0 ? gapValue(data.lap.gapBehind) : null;
            const gaps = [ahead === null ? '' : `${ahead.toFixed(1)} s ahead`, behind === null ? '' : `${behind.toFixed(1)} s behind`].filter(Boolean);
            let priority = '';
            if (data.penalties?.driveThrough > 0 || data.penalties?.stopGo > 0) priority = 'Serve your outstanding pit penalty.';
            else if (margin !== null && margin < 0) priority = 'Fuel saving is the priority.';
            else if (data.session.sc && data.session.sc !== 'Clear') priority = `${raceControl(data)}.`;
            else if (tyre && tyre[1] >= wearLimit) priority = 'Tyre wear is high. Check the pit rejoin estimate.';
            else if (behind !== null && behind < 1) priority = 'The car behind is inside one second.';
            const summary = [
                `P${data.lap.pos || '?'} on lap ${data.lap.lapNum || '?'} of ${data.session.lapsTotal || '?'}.`,
                Number.isFinite(data.session.lapsLeft) ? `${data.session.lapsLeft} laps after this one.` : '',
                gaps.length ? `Gaps: ${gaps.join(', ')}.` : '',
                margin === null ? '' : `Fuel margin ${margin >= 0 ? '+' : ''}${margin.toFixed(2)} laps.`,
                priority
            ].filter(Boolean).join(' ');
            return margin === null ? insufficient(`${summary} Fuel margin is unavailable.`) : summary;
        }]
    ];

    const questionIcons = [
        '<path d="M14.4 6L14 4H5v17h2v-7h5.6l.4 2h7V6h-5.6z"/>',
        '<path d="M19.77 7.23l.01-.01-3.72-3.72L15 4.56l2.11 2.11c-.94.36-1.61 1.26-1.61 2.33a2.5 2.5 0 0 0 2.5 2.5c.36 0 .69-.08 1-.21v7.21c0 .55-.45 1-1 1s-1-.45-1-1V14a2 2 0 0 0-2-2h-1V5c0-1.1-.9-2-2-2H6c-1.1 0-2 .9-2 2v16h10v-7.5h1.5v5a2.5 2.5 0 0 0 5 0V9c0-.69-.28-1.32-.73-1.77z"/>',
        '<path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 14c-2.21 0-4-1.79-4-4s1.79-4 4-4 4 1.79 4 4-1.79 4-4 4z"/>',
        '<path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-2 10h-4v4h-2v-4H7v-2h4V7h2v4h4v2z"/>',
        '<path d="M4 12l1.41 1.41L11 7.83V20h2V7.83l5.58 5.59L20 12l-8-8-8 8z"/>',
        '<path d="M20 12l-1.41-1.41L13 16.17V4h-2v12.17l-5.58-5.59L4 12l8 8 8-8z"/>',
        '<path d="M3.5 18.5l6-6 4 4L22 6.92 20.59 5.5l-7.09 7.09-4-4L2 17.09l1.5 1.41z"/>',
        '<path d="M15 1H9v2h6V1zm-4 13h2V8h-2v6zm8.03-6.61l1.42-1.42c-.43-.51-.9-.99-1.41-1.41l-1.42 1.42A8.962 8.962 0 0 0 12 4c-4.97 0-9 4.03-9 9s4.02 9 9 9a8.994 8.994 0 0 0 7.03-14.61z"/>',
        '<path d="M12 2L1 21h22L12 2zm1 16h-2v-2h2v2zm0-4h-2v-4h2v4z"/>',
        '<path d="M19.35 10.04C18.67 6.59 15.64 4 12 4 9.11 4 6.6 5.64 5.35 8.04 2.34 8.36 0 10.91 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96z"/>',
        '<path d="M11 21h-1l1-7H7.5c-.58 0-.57-.32-.38-.66.19-.34.05-.08.07-.12C8.48 10.94 10.42 7.54 13 3h1l-1 7h3.5c.49 0 .56.33.47.51l-.07.15C12.96 17.58 11 21 11 21z"/>',
        '<path d="M22.7 19l-9.1-9.1c.9-2.3.4-5-1.5-6.9-2-2-5-2.4-7.4-1.3L9 6 6 9 1.6 4.7C.4 7.1.9 10.1 2.9 12.1c1.9 1.9 4.6 2.4 6.9 1.5l9.1 9.1c.4.4 1 .4 1.4 0l2.3-2.3c.5-.4.5-1.1.1-1.4z"/>',
        '<path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z"/>',
        '<path d="M12 1a9 9 0 0 0-9 9v7a3 3 0 0 0 3 3h3v-8H5v-2a7 7 0 0 1 14 0v2h-4v8h3a3 3 0 0 0 3-3v-7a9 9 0 0 0-9-9z"/>'
    ];

    questions.forEach(([label, reply], idx) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'nav-btn engineer-q-btn';

        const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        icon.setAttribute('viewBox', '0 0 24 24');
        icon.setAttribute('width', '16');
        icon.setAttribute('height', '16');
        icon.setAttribute('fill', 'currentColor');
        icon.setAttribute('aria-hidden', 'true');
        icon.classList.add('engineer-q-icon');
        icon.innerHTML = questionIcons[idx] || questionIcons[questionIcons.length - 1];

        const text = document.createElement('span');
        text.className = 'engineer-q-text';
        text.textContent = label;

        button.append(icon, text);
        button.addEventListener('click', async () => {
            questionList.querySelectorAll('.engineer-q-btn.active').forEach(el => el.classList.remove('active'));
            button.classList.add('active');
            const id = ++request;
            questionLabel.textContent = label;
            const data = window.f1RaceViews.currentTelemetry();
            if (!data && label !== 'Where am I locking up?') {
                answer.textContent = insufficient('Waiting for live F1 telemetry.');
                return;
            }
            answer.textContent = 'Checking telemetry…';
            try {
                const message = await reply(data);
                if (id === request) answer.textContent = message;
            } catch {
                if (id === request) answer.textContent = insufficient('This telemetry update could not be retrieved.');
            }
        });
        questionList.append(button);
    });
    window.f1RaceEngineer = { onTelemetry: recordTiming };
})();
