// Messages between a phone's player page and the room screen embedded in it
// (phones-only rooms). The page sends its own snapshots down so the embedded
// screen doesn't run a second polling loop.
// TODO: remove this legacy ?screen postMessage bridge after one release
// (RoomScreen / SplitRoomScreen now render MirrorTvScreen directly).

export const ROOM_SCREEN_READY = "cp-room-screen-ready";
export const ROOM_SCREEN_VIEW = "cp-room-screen-view";
