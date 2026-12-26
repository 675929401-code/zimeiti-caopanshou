import {imagePath, videoPath} from './routes';

type MediaPage = 'image' | 'video';

// A mode toggle or a temporary trip to a picker belongs to the current work.
// A different primary destination starts a separate visit.
export function leavesMediaVisit(kind: MediaPage, target: URL) {
  if (target.searchParams.has('tab') && target.pathname === '/assets') return false;
  const other = kind === 'image' ? videoPath : imagePath;
  return [other, '/', '/agent-chat', '/canvas', '/assets'].includes(target.pathname);
}

// Session storage survives a reload, including keys for invisible tools.
// Never open the hidden editor's previous result on a subsequent navigation.
export function canResumeMedia(kind: MediaPage, path: string, navigation?: string) {
  return navigation === 'reload' && path === (kind === 'image' ? imagePath : videoPath);
}

// A different director must not wait for a failed or still loading history
// reference. Restoring a turn also changes the URL, but to its own director.
export function leavesDirectorRecovery(target:URL, restoring:string|undefined, destination:string|undefined) {
  return target.pathname===videoPath && !!target.searchParams.get('scene') &&
    !!destination && !!restoring && destination!==restoring;
}

type FileKey={id:string;serverId?:string;partnerId?:string};
export function sameSavedReferences(
  saved:readonly FileKey[],
  original:readonly (FileKey & {instanceId?:string})[],
) {
  return saved.length===original.length && saved.every((file,i)=>{
    const source=original[i];
    return (file.serverId||file.id)===source.id &&
      (!source.instanceId||file.id===source.instanceId) && file.partnerId===source.partnerId;
  });
}
