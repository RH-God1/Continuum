#!/bin/zsh
set -euo pipefail

recording=${1:?"usage: render-video.sh <recording> <en|zh-Hans> <light|dark> <output.mp4>"}
locale=${2:-en}
theme=${3:-light}
output=${4:-continuum-studio-${locale}.mp4}

case ${locale} in
  en|zh-Hans) ;;
  *) print -u2 "locale must be en or zh-Hans"; exit 2 ;;
esac

case ${theme} in
  light|dark) ;;
  *) print -u2 "theme must be light or dark"; exit 2 ;;
esac

command -v ffmpeg >/dev/null || {
  print -u2 "ffmpeg is required to render the video"
  exit 127
}

kit_dir=${0:A:h}
project_root=${kit_dir:h:h}
cover=${project_root}/docs/review-20260827/cover-${theme}.png
subtitles=${kit_dir}/continuum-studio-${locale}.srt

[[ -f ${recording} ]] || { print -u2 "recording not found: ${recording}"; exit 2; }
[[ -f ${cover} ]] || { print -u2 "cover not found: ${cover}"; exit 2; }
[[ -f ${subtitles} ]] || { print -u2 "subtitles not found: ${subtitles}"; exit 2; }
[[ ! -e ${output} ]] || { print -u2 "output already exists: ${output}"; exit 2; }

ffmpeg -n \
  -loop 1 -framerate 30 -i "${cover}" \
  -i "${recording}" \
  -f lavfi -t 5 -i anullsrc=r=48000:cl=stereo \
  -f lavfi -t 5 -i anullsrc=r=48000:cl=stereo \
  -filter_complex "[0:v]trim=duration=5,setpts=PTS-STARTPTS,format=yuv420p[intro];[1:v]trim=duration=95,setpts=PTS-STARTPTS,scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,format=yuv420p[demo];[0:v]trim=duration=5,setpts=PTS-STARTPTS,format=yuv420p[outro];[intro][demo][outro]concat=n=3:v=1:a=0,subtitles='${subtitles}'[video];[2:a]atrim=duration=5,asetpts=PTS-STARTPTS[a0];[1:a]atrim=duration=95,asetpts=PTS-STARTPTS[a1];[3:a]atrim=duration=5,asetpts=PTS-STARTPTS[a2];[a0][a1][a2]concat=n=3:v=0:a=1[audio]" \
  -map "[video]" -map "[audio]" \
  -c:v libx264 -preset medium -crf 18 -pix_fmt yuv420p \
  -c:a aac -b:a 192k -movflags +faststart -t 105 "${output}"
