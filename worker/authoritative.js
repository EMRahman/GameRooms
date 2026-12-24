import { makeBattle, applyNorthstar, northstarView } from './northstar.js';
import { makeIronRoutes, applyIronRoutes, ironRoutesView, endIronRoutes } from '../public/iron-routes-rules.js';
import { makeLandlord, applyLandlord, landlordView, endLandlord } from '../public/landlord-rules.js';
import { makeNightfall, applyNightfall, nightfallView, endNightfall, departNightfall, mayChatNightfall } from '../public/nightfall-rules.js';
import { makeSmuggledTruths, applySmuggledTruths, smuggledTruthsView, endSmuggledTruths, departSmuggledTruths } from './smuggled-truths.js';
import { makeConquest, applyConquest, conquestView, endConquest } from '../public/conquest-rules.js';

// Games whose state lives only in the Durable Object. Each seat receives its own view.
//   make(roundSeats, options, names, last) -> state; `last` is the finished game's state on a rematch
//   apply(state, seat, move, { host }) -> true when the move was legal (state is mutated in place)
//   view(state, seat) -> what that seat may see
//   finished(state) -> true once a rematch may start
//   end(state) -> scores an unfinished game now; the room calls it at its move limit.
//     Northstar has none because a battle cannot come near the limit.
//   depart(state, seat) -> optional: takes one player out so the round can go on without them.
//     Games without it end when anyone leaves. In games with it, only the host can end the round.
//   mayChat(state, seat) -> optional: whether this seat may write in the room chat right now.
export const authoritative = {
  northstar: {
    make: () => makeBattle(),
    apply: applyNorthstar,
    view: northstarView,
    finished: state => state.stage === 'finished',
  },
  iron_routes: {
    make: makeIronRoutes,
    apply: applyIronRoutes,
    view: ironRoutesView,
    finished: state => Boolean(state.over),
    end: endIronRoutes,
  },
  landlord: {
    make: makeLandlord,
    apply: applyLandlord,
    view: landlordView,
    finished: state => Boolean(state.over),
    end: endLandlord,
  },
  conquest: {
    make: makeConquest,
    apply: applyConquest,
    view: conquestView,
    finished: state => Boolean(state.over),
    end: endConquest,
  },
  nightfall: {
    make: makeNightfall,
    apply: applyNightfall,
    view: nightfallView,
    finished: state => Boolean(state.over),
    end: endNightfall,
    depart: departNightfall,
    mayChat: mayChatNightfall,
  },
  smuggled_truths: {
    make: makeSmuggledTruths,
    apply: applySmuggledTruths,
    view: smuggledTruthsView,
    finished: state => Boolean(state.over),
    end: endSmuggledTruths,
    depart: departSmuggledTruths,
  },
};
