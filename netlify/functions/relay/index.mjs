import {getDatabase} from '@netlify/database';
import {createRoomHandler} from '../../../shared/room-handler.mjs';

export const config={path:'/api/relay'};
let gameDB;
export default createRoomHandler(()=> (gameDB ??= getDatabase()).pool);
