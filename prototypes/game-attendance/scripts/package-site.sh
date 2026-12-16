#!/usr/bin/env bash
# Copy the same CSS/assets that the OBHL React frontend imports. No external requests.
set -euo pipefail
cd "$(dirname "$0")/.."
classes=$1
src=${ATTENDANCE_FRONTEND_SRC:-../../frontend/src}
fonts=../obhl-web-assets/fonts
mkdir -p "$classes/brand/fonts" "$classes/assets/images"
cat "$src/styles/theme.css" "$src/styles/obi.css" "$src/index.css" \
  "$src/components/PublicLayout.css" "$src/components/common/UserPill.css" \
  "$src/components/SchedulePage.css" "$src/components/public/GamePreview.css" \
  "$src/components/user/Dashboard.css" "$src/components/gm/GMTeam.css" > "$classes/site.css"
cp "$src"/assets/images/{buzzard-logo.png,buzzard-full.jpg,Hg5oI1.jpg} "$classes/assets/images/"
cp "$fonts"/fonts.css "$fonts"/*.ttf "$classes/brand/fonts/"
cp src/demo/resources/attendance.css src/demo/resources/attendance-navigation.js "$classes/"
