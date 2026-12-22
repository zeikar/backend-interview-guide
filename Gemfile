source "https://rubygems.org"

# GitHub Pages builds the site with its own gems and ignores this file. These pins
# mirror https://pages.github.com/versions.json so a local build matches it; the
# github-pages gem itself does not install on Ruby 4.
group :jekyll_plugins do
  gem "jekyll", "3.10.0"
  gem "jekyll-default-layout", "0.1.5"
  gem "jekyll-include-cache", "0.2.1"
  gem "jekyll-optional-front-matter", "0.3.2"
  gem "jekyll-readme-index", "0.3.0"
  gem "jekyll-redirect-from", "0.16.0"
  gem "jekyll-relative-links", "0.6.1"
  gem "jekyll-remote-theme", "0.4.3"
  gem "jekyll-seo-tag", "2.8.0"
  gem "jekyll-sitemap", "1.4.0"
  gem "jekyll-titles-from-headings", "0.5.3"
end

gem "kramdown", "2.4.0"
gem "kramdown-parser-gfm", "1.1.0"
gem "rake" # runtime dependency of the just-the-docs theme
gem "rouge", "3.30.0"
gem "webrick", "~> 1.8"

# Dropped from Ruby's default gems but still required by the pinned versions above.
gem "base64"
gem "bigdecimal"
gem "logger"
gem "ostruct"
