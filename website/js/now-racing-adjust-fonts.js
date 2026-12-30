// table#main-table is the main racing table

var FontAdjuster = {
  last_table_bottom: 0,
  last_table_right: 0,
  original_font_size: 0,

  start: function() {
    if ($("#main-table td.photo").length == 0) {
      return;  // No lanes yet, so there's no table to fit to the screen.
    }
    this.table_resized();
    setInterval(function () { FontAdjuster.adjust_fonts(); }, 75);
  },

  // When the table has new content, try going back to the original font size
  // and then shrink as necessary.
  reset: function() {
    $("#main-table td").css('font-size', this.original_font_size);
  },

  table_resized: function() {
    var cells = $("#main-table td.photo");
    if (cells.length == 0) {
      return;  // No lanes yet, so there's nothing to size.
    }
    var row_height =
        Math.floor(($(window).height() - cells.offset().top) / cells.length) -
        this.parse_px(cells.css('border-bottom-width'));

    // All rows the same height: otherwise the table hands its spare height
    // out by content, and a row with a photo ends up much taller
    $("#main-table tr[data-lane]").css('height', row_height);

    // Text a bit under half the row's height, so the rows have room to
    // breathe, and no wider than a share of the screen, so names stay on one
    // line when there are only a few lanes
    this.original_font_size = Math.min(0.42 * row_height,
                                       0.045 * $(window).width());
  },

  adjust_fonts: function() {
    this.adjust_table_fonts();
    this.adjust_banner_font();
  },

  adjust_banner_font: function() {
    var title = $(".banner .banner_title");
    var client_rect = title.get(0).getBoundingClientRect();
    if (client_rect.height > 60) {
      title.css('font-size', Math.round(0.90 * this.parse_px(title.css('font-size'))) + 'px');
    }
  },
  
  adjust_table_fonts: function() {
    var client_rect = document.getElementById("main-table").getBoundingClientRect();

    if (client_rect.bottom != this.last_table_bottom) {
      this.last_table_bottom = client_rect.bottom;
      var border_bottom_width = this.parse_px($("#main-table td").css('border-bottom-width'));
      if (client_rect.bottom > $(window).height() + border_bottom_width / 2) {
        $("#main-table td").css('font-size', Math.round(0.90 * this.font_size()) + "px");
      }
    }

    // Under some circumstances, the table displays too wide for a narrow
    // window, even if it fits vertically.
    if (client_rect.right != this.last_table_right) {
      this.last_table_right = client_rect.right;
      var border_right_width = this.parse_px($("#main-table td").css('border-right-width'));
      if (client_rect.right > $(window).width() + border_right_width / 2) {
        $("#main-table td").css('font-size', Math.round(0.90 * this.font_size()) + "px");
      }
    }
  },

  font_size: function() {
    return this.parse_px($("#main-table td").css('font-size'));
  },

  parse_px: function(css_value) {
    // css_value is expected to end in "px", so we strip that off.
    return parseInt(css_value.substring(0, css_value.length - 2), 10);
  }
};

$(function() { FontAdjuster.start(); });
