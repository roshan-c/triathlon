cask "triathlon" do
  version "4.1.0"
  sha256 :no_check

  url "https://github.com/roshan-c/triathlon/releases/download/v4.1.0/Triathlon-macos-arm64.app.zip"
  name "Triathlon"
  desc "Native Triathlon issues client"
  homepage "https://github.com/roshan-c/triathlon"

  app "Triathlon.app"
end
