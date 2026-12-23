// Will render a Question with multiple choices for answers.

// Options format:
// {
//   title: "Optional title for question box",
//   question: "Question text",
//   answers: [{text: "Answer text", correct: false}, ...],
//   singleAnswer: true, // or false, will change rendered output slightly.
//   singlePoint: true,  // True if question give a single point score only
//                       // if all are correct, false to give 1 point per
//                       // correct answer. (Only for singleAnswer=false)
//   randomAnswers: false  // Whether to randomize the order of answers.
// }
//
// Events provided:
// - h5pQuestionAnswered: Triggered when a question has been answered.

var H5P = H5P || {};

/**
 * Keep helpers out of the global scope (shared names collide in CP editor).
 */
(function () {
/**
 * @param {*} value
 * @returns {boolean}
 */
function isTruthy(value) {
  return value === true || value === 1 || value === '1' || value === 'true';
}

/**
 * @param {H5P.MultiChoiceCFRD} instance
 * @returns {Object|null}
 */
function getInstructionsOptions(instance) {
  var instructions = instance && instance.options && instance.options.instructions;
  var text;

  if (!instructions || !isTruthy(instructions.enabled)) {
    return null;
  }

  text = (instructions.text === undefined || instructions.text === null) ?
    '' :
    String(instructions.text).trim();

  if (!text) {
    return null;
  }

  return {
    id: instance.contentId || instance.id,
    text: text,
    displayMode: instructions.displayMode || 'both',
    introButtonLabel: instructions.introButtonLabel || 'Start',
    tabButtonLabel: instructions.tabButtonLabel || 'Instructions',
    tabButtonLabelOpen: instructions.tabButtonLabelOpen,
    appearance: H5P.jQuery.extend(true, {}, instructions.appearance || {}),
    animation: H5P.jQuery.extend(true, {}, instructions.animation || {}),
    startCollapsed: instructions.startCollapsed === undefined ?
      true :
      isTruthy(instructions.startCollapsed)
  };
}

/**
 * Embedded instances (Course Presentation, Interactive Video) delegate
 * instructions to the host, which sizes them for the whole activity.
 *
 * @param {H5P.MultiChoiceCFRD} instance
 * @returns {boolean}
 */
function isEmbeddedInstance(instance) {
  return !!(instance && typeof instance.isRoot === 'function' && !instance.isRoot());
}

/**
 * @param {H5P.MultiChoiceCFRD} instance
 * @param {H5P.jQuery} $fallbackContainer
 */
function scheduleInstructionsAttach(instance, $fallbackContainer) {
  if (isEmbeddedInstance(instance)) {
    return;
  }

  [0, 200, 500].forEach(function (delay) {
    setTimeout(function () {
      var instructions = getInstructionsOptions(instance);
      var $target = (instance.$playArea && instance.$playArea.length) ?
        instance.$playArea :
        ((instance.$instructionsTarget && instance.$instructionsTarget.length) ?
          instance.$instructionsTarget :
          $fallbackContainer);
      var attached;

      if (!instructions || !$target || !$target.length) {
        return;
      }

      if (
        $target.find('.h5p-instructions-root').length ||
        ($target.parent().length && $target.parent().children('.h5p-instructions-root').length)
      ) {
        instance.trigger('resize');
        return;
      }

      if (H5P.Instructions && typeof H5P.Instructions.attach === 'function') {
        attached = H5P.Instructions.attach($target, instructions);

        if (attached) {
          instance.trigger('resize');
        }
      }
    }, delay);
  });
}

/**
 * @param {H5P.MultiChoiceCFRD} instance
 */
function refreshInstructionsScale(instance) {
  var instructions = getInstructionsOptions(instance);
  var $target = (instance.$playArea && instance.$playArea.length) ?
    instance.$playArea :
    ((instance.$instructionsTarget && instance.$instructionsTarget.length) ?
      instance.$instructionsTarget :
      null);

  if (!instructions || !$target || !$target.length) {
    return;
  }

  if (H5P.Instructions && typeof H5P.Instructions.updateScale === 'function') {
    H5P.Instructions.updateScale($target, instructions);
  }
}

/**
 * Wrap activity content in an inner play area; keep evaluation footer outside flex 16:9.
 *
 * @param {H5P.jQuery} $container
 * @returns {H5P.jQuery}
 */
function setupPlayAreaLayout($container) {
  var $ = H5P.jQuery;
  var $playArea = $container.children('.h5p-mc-play-area').first();
  var playAreaSelectors = [
    '.h5p-question-image',
    '.h5p-question-video',
    '.h5p-question-audio',
    '.h5p-question-introduction',
    '.h5p-question-content'
  ];

  if (!$playArea.length) {
    $playArea = $('<div>', { 'class': 'h5p-mc-play-area' });
    $container.prepend($playArea);
  }

  playAreaSelectors.forEach(function (selector) {
    $container.children(selector).appendTo($playArea);
  });

  return $playArea;
}

/**
 * Whether setFeedback will show overall feedback as a popup in the play area.
 *
 * @param {string} content
 * @param {object} [popupSettings]
 * @returns {boolean}
 */
function usesFeedbackPopup(content, popupSettings) {
  return popupSettings != null &&
    popupSettings.showAsPopup === true &&
    content !== undefined &&
    String(content).trim().length > 0;
}

/**
 * QuestionCFRD appends the feedback popup inside .h5p-question-content, which scrolls
 * and clips (overflow). Move popup + tail to .h5p-mc-play-area so they overlay the frame.
 * Must run before Question's deferred positionFeedbackPopup (setTimeout 0) so the parent
 * used for centering is already the play area.
 *
 * @param {H5P.MultiChoiceCFRD} instance
 */
function hoistFeedbackPopupToPlayArea(instance) {
  var $ = H5P.jQuery;
  var $playArea = instance && instance.$playArea;
  var $popup;
  var $tail;

  if (!$playArea || !$playArea.length) {
    return;
  }

  $popup = $playArea.find('.h5p-question-feedback.h5p-question-popup').first();
  if (!$popup.length) {
    return;
  }

  $tail = $popup.siblings('.h5p-question-feedback-tail');
  if (!$tail.length) {
    $tail = $playArea.find('.h5p-question-feedback-tail').first();
  }

  if (!$popup.parent().is($playArea)) {
    $popup.appendTo($playArea);
  }

  if ($tail.length && !$tail.parent().is($playArea)) {
    $tail.appendTo($playArea);
  }
}

/**
 * Move inline scorebar/feedback out of the play area (QuestionCFRD insert() anchors
 * after content, which lives inside .h5p-mc-play-area after setupPlayAreaLayout).
 * Popup feedback stays in the play area (direct child after hoist).
 *
 * @param {H5P.jQuery} $container
 */
function normalizeInlineEvaluationLayout($container) {
  var $ = H5P.jQuery;
  var $playArea = $container.children('.h5p-mc-play-area').first();
  var $feedback;
  var $scorebar;
  var $buttons;

  if (!$playArea.length) {
    return;
  }

  $playArea.children('.h5p-question-feedback:not(.h5p-question-popup)').appendTo($container);
  $playArea.children('.h5p-question-scorebar').appendTo($container);

  $feedback = $container.children('.h5p-question-feedback:not(.h5p-question-popup)');
  $scorebar = $container.children('.h5p-question-scorebar');
  $buttons = $container.children('.h5p-question-buttons');

  // Reinserting an element restarts its CSS animation, so skip it when already in place.
  if ($scorebar.length && $buttons.length && !$scorebar.next().is($buttons)) {
    $scorebar.insertBefore($buttons);
  }

  if ($feedback.length && $scorebar.length) {
    $feedback.insertBefore($scorebar);
  }
  else if ($feedback.length && $buttons.length) {
    $feedback.insertBefore($buttons);
  }
}

/**
 * @param {H5P.jQuery} $container
 * @param {H5P.MultiChoiceCFRD} [instance]
 */
function scheduleInlineEvaluationLayout($container, instance) {
  [0, 50, 160, 350].forEach(function (delay) {
    setTimeout(function () {
      if ($container && $container.length) {
        normalizeInlineEvaluationLayout($container);

        if (instance && typeof instance.trigger === 'function') {
          instance.trigger('resize');
        }
      }
    }, delay);
  });
}

/**
 * @param {H5P.MultiChoiceCFRD} instance
 */
function scheduleDeferredResize(instance) {
  requestAnimationFrame(function () {
    instance.trigger('resize');

    requestAnimationFrame(function () {
      instance.trigger('resize');
    });
  });

  [50, 150, 350].forEach(function (delay) {
    setTimeout(function () {
      instance.trigger('resize');
    }, delay);
  });
}

/**
 * Attach context image after the play area is in the DOM.
 *
 * @param {H5P.MultiChoiceCFRD} instance
 */
function scheduleContextImageAttach(instance) {
  var pending = instance.pendingContextImage;

  if (!pending || !pending.$container || !pending.$container.length) {
    return;
  }

  [0, 50, 200].forEach(function (delay) {
    setTimeout(function () {
      if (!pending.$container || !pending.$container.length) {
        return;
      }

      if (pending.$container.children().length) {
        return;
      }

      attachContextImage(pending.context, instance.contentId, pending.$container);
    }, delay);
  });
}

/**
 * @param {string} html
 * @returns {string}
 */
function stripHtmlText(html) {
  var decoder = document.createElement('div');
  decoder.innerHTML = html || '';
  return (decoder.textContent || decoder.innerText || '').replace(/[\n\r]+|[\s]{2,}/g, ' ').trim();
}

var AlternativeLabelModule = H5P.MultiChoiceCFRD && H5P.MultiChoiceCFRD.AlternativeLabel;

/**
 * @param {number} displayIndex
 * @param {string} text
 * @param {object} alternativeLabels
 * @returns {string}
 */
function getAnswerInnerHtml(displayIndex, text, alternativeLabels) {
  var prefix = AlternativeLabelModule ?
    AlternativeLabelModule.getAlternativeLabel(displayIndex, alternativeLabels) :
    '';

  if (!prefix) {
    return text;
  }

  return '<span class="h5p-mc-alternative-prefix" aria-hidden="true">' +
    prefix +
    '</span><span class="h5p-mc-alternative-label">' +
    text +
    '</span>';
}

/**
 * @param {number} displayIndex
 * @param {string} text
 * @param {object} alternativeLabels
 * @returns {string|undefined}
 */
function getAnswerAriaLabel(displayIndex, text, alternativeLabels) {
  var prefix = AlternativeLabelModule ?
    AlternativeLabelModule.getAlternativeLabel(displayIndex, alternativeLabels) :
    '';

  if (!prefix || !AlternativeLabelModule) {
    return undefined;
  }

  return AlternativeLabelModule.prependLabel(prefix, stripHtmlText(text));
}

/**
 * @param {object} context
 * @returns {boolean}
 */
function hasContextText(context) {
  return !!(context && context.text && stripHtmlText(context.text));
}

/**
 * @param {object} context
 * @returns {boolean}
 */
function hasContextImage(context) {
  var media = context && context.media;
  var type = media && media.type;
  return !!(type && type.library && type.params && type.params.file);
}

/**
 * @param {object} context
 * @returns {string|null}
 */
function getContextLayoutClass(context) {
  var hasText = hasContextText(context);
  var hasImage = hasContextImage(context);

  if (!hasText && !hasImage) {
    return null;
  }

  if (hasText && hasImage) {
    return 'h5p-mc-context--both';
  }

  if (hasText) {
    return 'h5p-mc-context--text-only';
  }

  return 'h5p-mc-context--image-only';
}

/**
 * @param {object} context
 * @param {number} contentId
 * @param {H5P.jQuery} $container
 */
function attachContextImage(context, contentId, $container) {
  var media = context && context.media;
  var library = media && media.type;

  if (!library || !library.library || !$container || !$container.length) {
    return;
  }

  H5P.newRunnable(library, contentId, $container);
}

/**
 * Migrate legacy top-level media (image above question) to context.media.
 *
 * @param {object} params
 */
function migrateMediaToContext(params) {
  var media;
  var library;

  if (!params || params.context || !params.media) {
    return;
  }

  media = params.media;
  if (!media.type) {
    delete params.media;
    return;
  }

  library = media.type;
  if (library && library.library && library.library.indexOf('H5P.Image') === 0) {
    params.context = {
      media: {
        type: library,
        disableImageZooming: media.disableImageZooming || false
      }
    };
  }

  delete params.media;
}

/**
 * @typedef {Object} Options
 *   Options for multiple choice
 *
 * @property {Object} behaviour
 * @property {boolean} behaviour.confirmCheckDialog
 * @property {boolean} behaviour.confirmRetryDialog
 *
 * @property {Object} UI
 * @property {string} UI.tipsLabel
 *
 * @property {Object} [confirmRetry]
 * @property {string} [confirmRetry.header]
 * @property {string} [confirmRetry.body]
 * @property {string} [confirmRetry.cancelLabel]
 * @property {string} [confirmRetry.confirmLabel]
 *
 * @property {Object} [confirmCheck]
 * @property {string} [confirmCheck.header]
 * @property {string} [confirmCheck.body]
 * @property {string} [confirmCheck.cancelLabel]
 * @property {string} [confirmCheck.confirmLabel]
 */

/**
 * Module for creating a multiple choice question
 *
 * @param {Options} options
 * @param {number} contentId
 * @param {Object} contentData
 * @returns {H5P.MultiChoiceCFRD}
 * @constructor
 */
var PlayArea = H5P.MultiChoiceCFRD && H5P.MultiChoiceCFRD.PlayArea;
var AppearanceModule = H5P.MultiChoiceCFRD && H5P.MultiChoiceCFRD.Appearance;

/**
 * Apply activity appearance CSS variables to the play area and root wrapper.
 *
 * @param {H5P.MultiChoiceCFRD} instance
 */
function applyActivityAppearance(instance) {
  var appearance;
  var overallFeedback;
  var appearanceOptions;

  if (!AppearanceModule || !instance) {
    return;
  }

  appearance = instance.options.appearance;
  overallFeedback = instance.options.overallFeedback;
  appearanceOptions = {
    singleAnswer: !!(instance.options.behaviour && instance.options.behaviour.singleAnswer)
  };

  if (instance.$playArea && instance.$playArea.length) {
    AppearanceModule.scheduleAppearance(
      instance.$playArea,
      appearance,
      overallFeedback,
      appearanceOptions
    );
  }

  if (instance.$container && instance.$container.length) {
    AppearanceModule.schedulePlayAreaRootBackground(instance.$container, appearance, overallFeedback);
  }
}

/**
 * Apply shared action button appearance.
 *
 * @param {H5P.MultiChoiceCFRD} instance
 */
function applyActionButtonAppearance(instance) {
  var actionButtons = instance.options.appearance && instance.options.appearance.actionButtons;

  if (!actionButtons || typeof instance.setActionButtonAppearance !== 'function') {
    return;
  }

  if (H5P.QuestionCFRD.hasActionButtonAppearance &&
      H5P.QuestionCFRD.hasActionButtonAppearance(actionButtons)) {
    instance.setActionButtonAppearance(actionButtons);
  }
}

H5P.MultiChoiceCFRD = function (options, contentId, contentData) {
  // MultiChoiceQuestion keeps this constructor after H5P.MultiChoiceCFRD
  // is replaced by the question set. Checking the global name would make
  // each round create another set.
  if (!(this instanceof MultiChoiceQuestion)) {
    return new MultiChoiceQuestion(options, contentId, contentData);
  }
  var self = this;
  this.contentId = contentId;
  this.contentData = contentData;
  H5P.QuestionCFRD.call(self, 'multichoice');
  var $ = H5P.jQuery;

  var defaults = {
    image: null,
    question: "No question text provided",
    answers: [
      {
        tipsAndFeedback: {
          tip: '',
          chosenFeedback: '',
          notChosenFeedback: ''
        },
        text: "Answer 1",
        correct: true
      }
    ],
    overallFeedback: {
      popupBackgroundColor: '#ffffff',
      feedbackBodyFontSize: 1,
      feedbackCloseIconSize: 1.2,
      overallFeedback: []
    },
    weight: 1,
    userAnswers: [],
    UI: {
      checkAnswerButton: 'Check',
      submitAnswerButton: 'Submit',
      showSolutionButton: 'Show solution',
      tryAgainButton: 'Try again',
      scoreBarLabel: 'You got :num out of :total points',
      feedbackPopupCloseLabel: 'Close',
      showFeedbackButtonLabel: 'Show feedback',
      tipAvailable: "Tip available",
      feedbackAvailable: "Feedback available",
      readFeedback: 'Read feedback',
      shouldCheck: "Should have been checked",
      shouldNotCheck: "Should not have been checked",
      noInput: 'Input is required before viewing the solution',
      a11yCheck: 'Check the answers. The responses will be marked as correct, incorrect, or unanswered.',
      a11yShowSolution: 'Show the solution. The task will be marked with its correct solution.',
      a11yRetry: 'Retry the task. Reset all responses and start the task over again.',
    },
    behaviour: {
      enableRetry: true,
      enableSolutionsButton: true,
      enableCheckButton: true,
      type: 'auto',
      singlePoint: true,
      randomAnswers: false,
      showSolutionsRequiresInput: true,
      autoCheck: false,
      passPercentage: 100,
      showScorePoints: true
    },
    alternativeLabels: {
      enabled: false,
      style: 'uppercase',
      separator: 'period'
    },
    appearance: {}
  };
  var params = $.extend(true, defaults, options);
  self.options = params;
  migrateMediaToContext(params);

  if (Array.isArray(params.overallFeedback)) {
    params.overallFeedback = {
      popupBackgroundColor: '#ffffff',
      feedbackBodyFontSize: 1,
      feedbackCloseIconSize: 1.2,
      overallFeedback: params.overallFeedback
    };
  }
  else if (params.overallFeedback && typeof params.overallFeedback === 'object') {
    if (!params.overallFeedback.popupBackgroundColor) {
      params.overallFeedback.popupBackgroundColor = '#ffffff';
    }
    if (params.overallFeedback.feedbackBodyFontSize == null) {
      params.overallFeedback.feedbackBodyFontSize = 1;
    }
    if (params.overallFeedback.feedbackCloseIconSize == null) {
      params.overallFeedback.feedbackCloseIconSize = 1.2;
    }
  }

  self.playAreaSize = PlayArea ? PlayArea.getDesignSize() : null;

  var originalSetFeedback = self.setFeedback;
  if (typeof originalSetFeedback === 'function') {
    self.setFeedback = function (content, score, maxScore, scoreBarLabel, helpText, popupSettings) {
      var result = originalSetFeedback.apply(self, arguments);

      if (usesFeedbackPopup(content, popupSettings)) {
        hoistFeedbackPopupToPlayArea(self);
      }
      else if (self.$container && self.$container.length) {
        // QuestionCFRD inserts the scorebar inside the play area. Move it to the
        // footer before the browser paints, so it does not push the alternatives.
        normalizeInlineEvaluationLayout(self.$container);
        scheduleInlineEvaluationLayout(self.$container, self);
      }

      return result;
    };
  }

  var originalShowFeedbackPopup = self.showFeedbackPopup;
  if (typeof originalShowFeedbackPopup === 'function') {
    self.showFeedbackPopup = function () {
      var result = originalShowFeedbackPopup.apply(self, arguments);
      hoistFeedbackPopupToPlayArea(self);
      return result;
    };
  }

  var originalAttach = self.attach;
  self.attach = function ($container) {
    self.$container = $container;
    originalAttach.call(self, $container);
    self.$playArea = setupPlayAreaLayout($container);
    scheduleContextImageAttach(self);
    scheduleInstructionsAttach(self, self.$playArea);

    if (window.ResizeObserver && !self.playAreaResizeObserver && self.$playArea.length) {
      self.playAreaResizeObserver = new ResizeObserver(function () {
        self.trigger('resize');
      });
      self.playAreaResizeObserver.observe(self.$playArea[0]);
    }

    scheduleDeferredResize(self);
    applyActivityAppearance(self);
    applyActionButtonAppearance(self);
  };

  self.on('resize', function (event) {
    if (event && event.data && event.data.repositionOnly) {
      return;
    }

    var design = self.playAreaSize;
    var rootEl;
    var layout;
    var fontSize;
    var scaleKey;

    if (!self.$playArea || !self.$playArea.length || !PlayArea || !design) {
      return;
    }

    if (!self.$playArea.is(':visible')) {
      // Hidden rounds stay hidden until navigation. Retrying resize there
      // schedules more resize events and keeps the activity busy.
      if (self.parent) {
        return;
      }
      scheduleDeferredResize(self);
      return;
    }

    rootEl = (self.$container && self.$container.length) ?
      self.$container[0] :
      self.$playArea[0];
    layout = PlayArea.getLayoutDimensions(rootEl);
    scaleKey = layout.scale.toFixed(4);
    fontSize = layout.fontSize + 'px';

    if (self.$container && self.$container.length) {
      self.$container.css({
        width: layout.widthPx,
        maxWidth: '100%',
        height: layout.heightPx
      });
    }

    self.$playArea.css({
      width: '100%',
      height: '',
      fontSize: fontSize,
      '--mc-scale': scaleKey
    });

    if (self.$playArea) {
      var $popup = self.$playArea.find('.h5p-question-feedback.h5p-question-popup');
      $popup.css('fontSize', fontSize);

      if ($popup.length && $popup.hasClass('h5p-question-visible')) {
        setTimeout(function () {
          self.trigger('resize', {repositionOnly: true});
        }, 0);
      }
    }

    refreshInstructionsScale(self);
    applyActivityAppearance(self);
  });

  // Keep track of number of correct choices
  var numCorrect = 0;

  // Loop through choices
  for (var i = 0; i < params.answers.length; i++) {
    var answer = params.answers[i];

    // Make sure tips and feedback exists
    answer.tipsAndFeedback = answer.tipsAndFeedback || {};

    if (params.answers[i].correct) {
      // Update number of correct choices
      numCorrect++;
    }
  }

  // Determine if no choices is the correct
  var blankIsCorrect = (numCorrect === 0);

  // Determine task type
  if (params.behaviour.type === 'auto') {
    // Use single choice if only one choice is correct
    params.behaviour.singleAnswer = (numCorrect === 1);
  }
  else {
    params.behaviour.singleAnswer = (params.behaviour.type === 'single');
  }

  var getCheckboxOrRadioIcon = function (radio, selected) {
    var icon;
    if (radio) {
      icon = selected ? '&#xe603;' : '&#xe600;';
    }
    else {
      icon = selected ? '&#xe601;' : '&#xe602;';
    }
    return icon;
  };

  // Initialize buttons and elements.
  var $myDom;
  var $feedbackDialog;

  /**
   * Remove all feedback dialogs
   */
  var removeFeedbackDialog = function () {
    // Remove the open feedback dialogs.
    $myDom.unbind('click', removeFeedbackDialog);
    $myDom.find('.h5p-feedback-button, .h5p-feedback-dialog').remove();
    $myDom.find('.h5p-has-feedback').removeClass('h5p-has-feedback');
    if ($feedbackDialog) {
      $feedbackDialog.remove();
    }
  };

  var score = 0;
  var solutionsVisible = false;

  /**
   * Add feedback to element
   * @param {jQuery} $element Element that feedback will be added to
   * @param {string} feedback Feedback string
   */
  var addFeedback = function ($element, feedback) {
    $feedbackDialog = $('' +
    '<div class="h5p-feedback-dialog">' +
      '<div class="h5p-feedback-inner">' +
        '<div class="h5p-feedback-text">' + feedback + '</div>' +
      '</div>' +
    '</div>');

    //make sure feedback is only added once
    if (!$element.find($('.h5p-feedback-dialog')).length) {
      $feedbackDialog.appendTo($element.addClass('h5p-has-feedback'));
    }
  };

  /**
   * Register the different parts of the task with the H5P.QuestionCFRD structure.
   */
  self.registerDomElements = function () {
    var context = params.context;
    var contextLayoutClass = getContextLayoutClass(context);
    var contextTextId = 'multichoice-' + self.contentId + '-context';
    var $contextMedia;

    // Determine if we're using checkboxes or radio buttons
    for (var i = 0; i < params.answers.length; i++) {
      params.answers[i].checkboxOrRadioIcon = getCheckboxOrRadioIcon(params.behaviour.singleAnswer, params.userAnswers.indexOf(i) > -1);
    }

    // Register task content area
    $myDom = $('<ul>', {
      'class': 'h5p-answers',
      role: params.role,
      'aria-labelledby': params.labelId
    });

    for (let i = 0; i < params.answers.length; i++) {
      const answer = params.answers[i];
      answer.text = answer.text ?? '<div></div>';
      const innerHtml = getAnswerInnerHtml(i, answer.text, params.alternativeLabels);
      const ariaLabel = getAnswerAriaLabel(i, answer.text, params.alternativeLabels);
      const liAttrs = {
        'class': 'h5p-answer',
        role: answer.role,
        tabindex: answer.tabindex,
        'aria-checked': answer.checked,
        'data-id': i,
        html: '<div class="h5p-alternative-container"><span class="h5p-alternative-inner">' + innerHtml + '</span></div>',
        appendTo: $myDom
      };

      if (ariaLabel) {
        liAttrs['aria-label'] = ariaLabel;
      }

      $('<li>', liAttrs);
    }

    if (contextLayoutClass) {
      var $layout = $('<div>', {
        'class': 'h5p-mc-slide-layout'
      });
      var $contextAside = $('<aside>', {
        'class': 'h5p-mc-context',
        'aria-label': 'Context'
      });
      var $questionColumn = $('<div>', {
        'class': 'h5p-mc-question-column'
      });
      var questionAttrs = {
        id: params.labelId,
        'class': 'h5p-mc-question-intro h5p-question-introduction',
        html: params.question
      };

      if (hasContextText(context)) {
        questionAttrs['aria-describedby'] = contextTextId;
      }

      if (hasContextText(context)) {
        $contextAside.append($('<div>', {
          id: contextTextId,
          'class': 'h5p-mc-context-text',
          html: context.text
        }));
      }

      if (hasContextImage(context)) {
        $contextMedia = $('<div>', {
          'class': 'h5p-mc-context-media'
        });
        $contextAside.append($contextMedia);
      }

      $questionColumn.append($('<div>', questionAttrs));
      $questionColumn.append($myDom);
      $layout.append($contextAside);
      $layout.append($questionColumn);

      self.setContent($('<div>', {
        'class': 'h5p-mc-has-context ' + contextLayoutClass
      }).append($layout), {
        'class': (params.behaviour.singleAnswer ? 'h5p-radio' : 'h5p-check') + ' h5p-mc-with-context'
      });

      if ($contextMedia && $contextMedia.length) {
        self.pendingContextImage = {
          context: context,
          $container: $contextMedia
        };
      }
    }
    else {
      // Register Introduction
      self.setIntroduction('<div id="' + params.labelId + '">' + params.question + '</div>');

      self.setContent($myDom, {
        'class': params.behaviour.singleAnswer ? 'h5p-radio' : 'h5p-check'
      });
    }

    // Create tips:
    var $answers = $('.h5p-answer', $myDom).each(function (i) {

      var tip = params.answers[i].tipsAndFeedback.tip;
      if (tip === undefined) {
        return; // No tip
      }

      tip = tip.trim();
      var tipContent = tip
        .replace(/&nbsp;/g, '')
        .replace(/<p>/g, '')
        .replace(/<\/p>/g, '')
        .trim();
      if (!tipContent.length) {
        return; // Empty tip
      }
      else {
        $(this).addClass('h5p-has-tip');
      }

      // Add tip
      var $wrap = $('<div/>', {
        'class': 'h5p-multichoice-tipwrap',
        'aria-label': params.UI.tipAvailable + '.'
      });

      var $multichoiceTip = $('<div>', {
        'role': 'button',
        'tabindex': 0,
        'title': params.UI.tipsLabel,
        'aria-label': params.UI.tipsLabel,
        'aria-expanded': false,
        'class': 'multichoice-tip',
        appendTo: $wrap
      });

      var tipIconHtml = '<span class="joubel-icon-tip-normal">' +
                          '<span class="h5p-icon-shadow"></span>' +
                          '<span class="h5p-icon-speech-bubble"></span>' +
                          '<span class="h5p-icon-info"></span>' +
                        '</span>';

      $multichoiceTip.append(tipIconHtml);

      $multichoiceTip.click(function () {
        var $tipContainer = $multichoiceTip.parents('.h5p-answer');
        var openFeedback = !$tipContainer.children('.h5p-feedback-dialog').is($feedbackDialog);
        removeFeedbackDialog();

        // Do not open feedback if it was open
        if (openFeedback) {
          $multichoiceTip.attr('aria-expanded', true);

          // Add tip dialog
          addFeedback($tipContainer, tip);
          $feedbackDialog.addClass('h5p-has-tip');

          // Tip for readspeaker
          self.read(tip);
        }
        else {
          $multichoiceTip.attr('aria-expanded', false);
        }

        self.trigger('resize');

        // Remove tip dialog on dom click
        setTimeout(function () {
          $myDom.click(removeFeedbackDialog);
        }, 100);

        // Do not propagate
        return false;
      }).keydown(function (e) {
        if (e.which === 32) {
          $(this).click();
          return false;
        }
      });

      $('.h5p-alternative-container', this).append($wrap);
    });

    // Set event listeners.
    var toggleCheck = function ($ans) {
      if ($ans.attr('aria-disabled') === 'true') {
        return;
      }
      self.answered = true;
      var num = parseInt($ans.data('id'));
      if (params.behaviour.singleAnswer) {
        // Store answer
        params.userAnswers = [num];

        // Calculate score
        score = (params.answers[num].correct ? 1 : 0);

        // De-select previous answer
        $answers.not($ans).removeClass('h5p-selected').attr('tabindex', '-1').attr('aria-checked', 'false');

        // Select new answer
        $ans.addClass('h5p-selected').attr('tabindex', '0').attr('aria-checked', 'true');
      }
      else {
        if ($ans.attr('aria-checked') === 'true') {
          const pos = params.userAnswers.indexOf(num);
          if (pos !== -1) {
            params.userAnswers.splice(pos, 1);
          }

          // Do not allow un-checking when retry disabled and auto check
          if (params.behaviour.autoCheck && !params.behaviour.enableRetry) {
            return;
          }

          // Remove check
          $ans.removeClass('h5p-selected').attr('aria-checked', 'false');
        }
        else {
          params.userAnswers.push(num);
          $ans.addClass('h5p-selected').attr('aria-checked', 'true');
        }

        // Calculate score
        calcScore();
      }

      self.triggerXAPI('interacted');
      hideSolution($ans);

      if (params.userAnswers.length) {
        self.showButton('check-answer');
        self.hideButton('try-again');
        self.hideButton('show-solution');

        if (params.behaviour.autoCheck) {
          if (params.behaviour.singleAnswer) {
            // Only a single answer allowed
            checkAnswer();
          }
          else {
            // Show feedback for selected alternatives
            self.showCheckSolution(true);

            // Always finish task if it was completed successfully
            if (score === self.getMaxScore()) {
              checkAnswer();
            }
          }
        }
      }
    };

    $answers.click(function () {
      toggleCheck($(this));
    }).keydown(function (e) {
      if (e.keyCode === 32) { // Space bar
        // Select current item
        toggleCheck($(this));
        return false;
      }

      if (params.behaviour.singleAnswer) {
        switch (e.keyCode) {
          case 38:   // Up
          case 37: { // Left
            // Try to select previous item
            var $prev = $(this).prev();
            if ($prev.length) {
              toggleCheck($prev.focus());
            }
            return false;
          }
          case 40:   // Down
          case 39: { // Right
            // Try to select next item
            var $next = $(this).next();
            if ($next.length) {
              toggleCheck($next.focus());
            }
            return false;
          }
        }
      }
    });

    if (params.behaviour.singleAnswer) {
      // Special focus handler for radio buttons
      $answers.focus(function () {
        if ($(this).attr('aria-disabled') !== 'true') {
          $answers.not(this).attr('tabindex', '-1');
        }
      }).blur(function () {
        if (!$answers.filter('.h5p-selected').length) {
          $answers.first().add($answers.last()).attr('tabindex', '0');
        }
      });
    }

    // Adds check and retry button
    addButtons();
    if (!params.behaviour.singleAnswer) {

      calcScore();
    }
    else {
      if (params.userAnswers.length && params.answers[params.userAnswers[0]].correct) {
        score = 1;
      }
      else {
        score = 0;
      }
    }

    // Has answered through auto-check in a previous session
    if (hasCheckedAnswer && params.behaviour.autoCheck) {

      // Check answers if answer has been given or max score reached
      if (params.behaviour.singleAnswer || score === self.getMaxScore()) {
        checkAnswer();
      }
      else {
        // Show feedback for checked checkboxes
        self.showCheckSolution(true);
      }
    }
  };

  this.showAllSolutions = function () {
    if (solutionsVisible) {
      return;
    }
    solutionsVisible = true;

    $myDom.find('.h5p-answer').each(function (i, e) {
      var $e = $(e);
      var a = params.answers[i];
      const className = 'h5p-solution-icon-' + (params.behaviour.singleAnswer ? 'radio' : 'checkbox');

      if (a.correct) {
        $e.addClass('h5p-should').append($('<span/>', {
          'class': className,
          html: params.UI.shouldCheck + '.'
        }));
      }
      else {
        $e.addClass('h5p-should-not').append($('<span/>', {
          'class': className,
          html: params.UI.shouldNotCheck + '.'
        }));
      }
    }).find('.h5p-question-plus-one, .h5p-question-minus-one').remove();

    // Make sure input is disabled in solution mode
    disableInput();

    // Move focus back to the first alternative so that the user becomes
    // aware that the solution is being shown.
    $myDom.find('.h5p-answer:first-child').focus();

    //Hide buttons and retry depending on settings.
    self.hideButton('check-answer');
    self.hideButton('show-solution');
    if (params.behaviour.enableRetry) {
      self.showButton('try-again');
    }
    self.trigger('resize');
  };

  /**
   * Used in contracts.
   * Shows the solution for the task and hides all buttons.
   */
  this.showSolutions = function () {
    removeFeedbackDialog();
    self.showCheckSolution();
    self.showAllSolutions();
    disableInput();
    self.hideButton('try-again');
  };

  /**
   * Hide solution for the given answer(s)
   *
   * @private
   * @param {H5P.jQuery} $answer
   */
  var hideSolution = function ($answer) {
    $answer
      .removeClass('h5p-correct')
      .removeClass('h5p-wrong')
      .removeClass('h5p-should')
      .removeClass('h5p-should-not')
      .removeClass('h5p-has-feedback')
      .find('.h5p-question-plus-one, ' +
        '.h5p-question-minus-one, ' +
        '.h5p-answer-icon, ' +
        '.h5p-solution-icon-radio, ' +
        '.h5p-solution-icon-checkbox, ' +
        '.h5p-feedback-dialog')
        .remove();
  };

  /**
   *
   */
  this.hideSolutions = function () {
    solutionsVisible = false;

    hideSolution($('.h5p-answer', $myDom));

    this.removeFeedback(); // Reset feedback
    self.hideButton('show-feedback');

    self.trigger('resize');
  };

  /**
   * Resets the whole task.
   * Used in contracts with integrated content.
   * @private
   * @param {boolean} moveFocus True to move the focus to first option
   * This prevents loss of focus if reset from within content
   */
  this.resetTask = function (moveFocus = false) {
    for (let i = 0; i < params.answers.length; i++) {
      if (params.answers[i].checked) {
        delete params.answers[i].checked;
      }
    }
    self.answered = false;
    self.roundChecked = false;
    self.hideSolutions();
    params.userAnswers = [];
    removeSelections(moveFocus);
    self.showButton('check-answer');
    self.hideButton('try-again');
    self.hideButton('show-solution');
    self.hideButton('show-feedback');
    enableInput();
    $myDom?.find('.h5p-feedback-available').remove();

    // Nuevo intento: sin delete, setActivityStarted es no-op.
    // Las rondas del conjunto no emiten un attempted propio.
    if (!self.skipAttemptedOnReset) {
      delete self.activityStartTime;
      if (typeof self.setActivityStarted === 'function') {
        self.setActivityStarted();
      }
    }
  };

  var calculateMaxScore = function () {
    if (blankIsCorrect) {
      return params.weight;
    }
    var maxScore = 0;
    for (var i = 0; i < params.answers.length; i++) {
      var choice = params.answers[i];
      if (choice.correct) {
        maxScore += (choice.weight !== undefined ? choice.weight : 1);
      }
    }
    return maxScore;
  };

  this.getMaxScore = function () {
    return (!params.behaviour.singleAnswer && !params.behaviour.singlePoint ? calculateMaxScore() : params.weight);
  };

  /**
   * Check answer
   */
  var checkAnswer = function () {
    // Unbind removal of feedback dialogs on click
    $myDom.unbind('click', removeFeedbackDialog);

    // Remove all tip dialogs
    removeFeedbackDialog();

    if (params.behaviour.enableSolutionsButton) {
      self.showButton('show-solution');
    }
    if (params.behaviour.enableRetry) {
      self.showButton('try-again');
    }
    self.hideButton('check-answer');

    self.showCheckSolution();
    disableInput();

    self.roundChecked = true;

    if (!self.suppressAnsweredEvent) {
      var xAPIEvent = self.createAnsweredXAPIEvent();
      self.trigger(xAPIEvent);
    }

    self.trigger('round-checked');
  };

  /**
   * Restore a previously checked round without emitting another answered statement.
   */
  this.restoreCheckedAnswer = function () {
    self.suppressAnsweredEvent = true;
    checkAnswer();
    self.suppressAnsweredEvent = false;
  };

  /**
   * Adds the ui buttons.
   * @private
   */
  var addButtons = function () {
    var $content = $('[data-content-id="' + self.contentId + '"].h5p-content');
    var $containerParents = $content.parents('.h5p-container');

    // select find container to attach dialogs to
    var $container;
    if($containerParents.length !== 0) {
      // use parent highest up if any
      $container = $containerParents.last();
    }
    else if($content.length !== 0){
      $container = $content;
    }
    else  {
      $container = $(document.body);
    }

    // Show solution button
    self.addButton('show-solution', params.UI.showSolutionButton, function () {
      if (params.behaviour.showSolutionsRequiresInput && !self.getAnswerGiven(true)) {
        // Require answer before solution can be viewed
        self.updateFeedbackContent(params.UI.noInput);
        self.read(params.UI.noInput);
      }
      else {
        calcScore();
        self.showAllSolutions();
      }

    }, false, {
      'aria-label': params.UI.a11yShowSolution,
    });

    // Check button
    if (params.behaviour.enableCheckButton && (!params.behaviour.autoCheck || !params.behaviour.singleAnswer)) {
      self.addButton('check-answer', params.UI.checkAnswerButton,
        function () {
          self.answered = true;
          checkAnswer();
          $myDom.find('.h5p-answer:first-child').focus();
        },
        true,
        {
          'aria-label': params.UI.a11yCheck,
        },
        {
          confirmationDialog: {
            enable: params.behaviour.confirmCheckDialog,
            l10n: params.confirmCheck,
            instance: self,
            $parentElement: $container
          },
          contentData: self.contentData,
          textIfSubmitting: params.UI.submitAnswerButton,
        }
      );
    }

    // Try Again button
    self.addButton('try-again', params.UI.tryAgainButton, function () {
      self.resetTask(true);

      if (params.behaviour.randomAnswers) {
        // reshuffle answers
       var oldIdMap = idMap;
       idMap = getShuffleMap();
       var answersDisplayed = $myDom.find('.h5p-answer');
       // remember tips
       var tip = [];
       for (i = 0; i < answersDisplayed.length; i++) {
         tip[i] = $(answersDisplayed[i]).find('.h5p-multichoice-tipwrap');
       }
       // Those two loops cannot be merged or you'll screw up your tips
       for (i = 0; i < answersDisplayed.length; i++) {
         // move tips and answers on display
         var innerHtml = getAnswerInnerHtml(i, params.answers[i].text, params.alternativeLabels);
         var ariaLabel = getAnswerAriaLabel(i, params.answers[i].text, params.alternativeLabels);
         var $answer = $(answersDisplayed[i]);

         $answer.find('.h5p-alternative-inner').html(innerHtml);

         if (ariaLabel) {
           $answer.attr('aria-label', ariaLabel);
         }
         else {
           $answer.removeAttr('aria-label');
         }

         $(tip[i]).detach().appendTo($(answersDisplayed[idMap.indexOf(oldIdMap[i])]).find('.h5p-alternative-container'));
       }
     }
    }, false, {
      'aria-label': params.UI.a11yRetry,
    }, {
      confirmationDialog: {
        enable: params.behaviour.confirmRetryDialog,
        l10n: params.confirmRetry,
        instance: self,
        $parentElement: $container
      }
    });

    self.addButton('show-feedback', params.UI.showFeedbackButtonLabel, function () {
      self.showFeedbackPopup();
      self.hideButton('show-feedback');
    }, false);
    self.hideButton('show-feedback');
  };

  /**
   * Show overall feedback in a dismissible popup (QuestionCFRD).
   */
  var showOverallFeedback = function () {
    var max = self.getMaxScore();
    var ratio = max > 0 ? score / max : 0;
    var resolved = H5P.QuestionCFRD.resolveOverallFeedback(
      params.overallFeedback,
      ratio,
      self.contentId,
      score,
      max,
      { allowHtml: true, omitLead: true }
    );
    var popupSettings;

    if (resolved && resolved.html && resolved.html.trim().length > 0) {
      popupSettings = {
        showAsPopup: true,
        closeText: params.UI.feedbackPopupCloseLabel || 'Close',
        alwaysShowClose: true,
        dismissible: true,
        popupBackgroundColor: resolved.popupBackgroundColor,
        feedbackBodyFontSize: resolved.feedbackBodyFontSize,
        feedbackLeadFontSize: resolved.feedbackLeadFontSize,
        feedbackCloseIconSize: resolved.feedbackCloseIconSize,
        plainText: resolved.plainText,
        onClose: function () {
          self.showButton('show-feedback');
        }
      };
      self.hideButton('show-feedback');
    }

    self.setFeedback(
      resolved ? resolved.html : '',
      score,
      max,
      params.UI.scoreBarLabel,
      false,
      popupSettings
    );
  };

  /**
   * Shows feedback on the selected fields.
   * @public
   * @param {boolean} [skipFeedback] Skip showing feedback if true
   */
  this.showCheckSolution = function (skipFeedback) {
    var scorePoints;
    if (!(params.behaviour.singleAnswer || params.behaviour.singlePoint || !params.behaviour.showScorePoints)) {
      scorePoints = new H5P.QuestionCFRD.ScorePoints();
    }

    $myDom.find('.h5p-answer').each(function (i, e) {
      var $e = $(e);
      var a = params.answers[i];
      var chosen = ($e.attr('aria-checked') === 'true');
      if (chosen) {
        if (a.correct) {
          // May already have been applied by instant feedback
          if (!$e.hasClass('h5p-correct')) {
            $e.addClass('h5p-correct').append($('<span/>', {
              'class': 'h5p-answer-icon',
              html: params.UI.correctAnswer + '.'
            }));
          }
        }
        else {
          if (!$e.hasClass('h5p-wrong')) {
            $e.addClass('h5p-wrong').append($('<span/>', {
              'class': 'h5p-answer-icon',
              html: params.UI.wrongAnswer + '.'
            }));
          }
        }

        if (scorePoints) {
          var alternativeContainer = $e[0].querySelector('.h5p-alternative-container');

          var hidePenaltyPoint = !a.correct && params.behaviour.applyPenalties === false;
          if (!hidePenaltyPoint &&
              (!params.behaviour.autoCheck || alternativeContainer.querySelector('.h5p-question-plus-one, .h5p-question-minus-one') === null)) {
            alternativeContainer.appendChild(scorePoints.getElement(a.correct));
          }
        }
      }

      if (!skipFeedback) {
        if (chosen && a.tipsAndFeedback.chosenFeedback !== undefined && a.tipsAndFeedback.chosenFeedback !== '') {
          addFeedback($e, a.tipsAndFeedback.chosenFeedback);
        }
        else if (!chosen && a.tipsAndFeedback.notChosenFeedback !== undefined && a.tipsAndFeedback.notChosenFeedback !== '') {
          addFeedback($e, a.tipsAndFeedback.notChosenFeedback);
        }
      }
    });

    // Determine feedback
    var max = self.getMaxScore();

    // Disable task if maxscore is achieved
    var fullScore = (score === max);

    if (fullScore) {
      self.hideButton('check-answer');
      self.hideButton('try-again');
      self.hideButton('show-solution');
    }

    // Show feedback
    if (!skipFeedback) {
      showOverallFeedback();
    }

    self.trigger('resize');
  };

  /**
   * Disables choosing new input.
   */
  var disableInput = function () {
    $('.h5p-answer', $myDom).attr({
      'aria-disabled': 'true',
      'tabindex': '-1'
    }).removeAttr('role')
      .removeAttr('aria-checked');

    $('.h5p-answers').removeAttr('role');
  };

  /**
   * Enables new input.
   */
  var enableInput = function () {
    $('.h5p-answer', $myDom)
      .attr({
        'aria-disabled': 'false',
        'role': params.behaviour.singleAnswer ? 'radio' : 'checkbox',
      });

    $('.h5p-answers').attr('role', params.role);
  };

  var calcScore = function () {
    score = 0;
    for (const answer of params.userAnswers) {
      const choice = params.answers[answer];
      const weight = (choice.weight !== undefined ? choice.weight : 1);
      if (choice.correct) {
        score += weight;
      }
      else if (params.behaviour.applyPenalties !== false) {
        score -= weight;
      }
    }
    if (score < 0) {
      score = 0;
    }
    if (!params.userAnswers.length && blankIsCorrect) {
      score = params.weight;
    }
    if (params.behaviour.singlePoint) {
      score = (100 * score / calculateMaxScore()) >= params.behaviour.passPercentage ? params.weight : 0;
    }
  };

  /**
   * Removes selections from task.
   */
  var removeSelections = function (moveFocus) {
    var $answers = $('.h5p-answer', $myDom)
      .removeClass('h5p-selected')
      .attr('aria-checked', 'false');

    if (!params.behaviour.singleAnswer) {
      $answers.attr('tabindex', '0');
    }
    else {
      $answers.first().attr('tabindex', '0');
    }

    // Set focus to first option
    if (moveFocus || self.isRoot()) {
      $answers.first().focus();
    }

    calcScore();
  };

  /**
   * Get xAPI data.
   * Contract used by report rendering engine.
   *
   * @see contract at {@link https://h5p.org/documentation/developers/contracts#guides-header-6}
   */
  this.createAnsweredXAPIEvent = function () {
    var xAPIEvent = self.createXAPIEventTemplate('answered');
    addQuestionToXAPI(xAPIEvent);
    addResponseToXAPI(xAPIEvent);

    if (typeof self.getRoundDuration === 'function') {
      var duration = self.getRoundDuration();
      if (typeof duration === 'number' && xAPIEvent.data.statement.result) {
        xAPIEvent.data.statement.result.duration = 'PT' + (Math.round(duration * 100) / 100) + 'S';
      }
    }

    return xAPIEvent;
  };

  this.getXAPIData = function(){
    var xAPIEvent = this.createAnsweredXAPIEvent();
    return {
      statement: xAPIEvent.data.statement
    };
  };

  /**
   * Add the question itself to the definition part of an xAPIEvent
   */
  var addQuestionToXAPI = function (xAPIEvent) {
    var definition = xAPIEvent.getVerifiedStatementValue(['object', 'definition']);
    definition.description = {
      'en-US': params.question,
    };
    definition.type = 'http://adlnet.gov/expapi/activities/cmi.interaction';
    definition.interactionType = 'choice';
    definition.correctResponsesPattern = [];
    definition.choices = [];
    for (var i = 0; i < params.answers.length; i++) {
      definition.choices[i] = {
        'id': params.answers[i].originalOrder + '',
        'description': {
          // Remove tags, must wrap in div tag because jQuery 1.9 will crash if the string isn't wrapped in a tag.
          'en-US': $('<div>' + params.answers[i].text + '</div>').text()
        }
      };
      if (params.answers[i].correct) {
        if (!params.singleAnswer) {
          if (definition.correctResponsesPattern.length) {
            definition.correctResponsesPattern[0] += '[,]';
            // This looks insane, but it's how you separate multiple answers
            // that must all be chosen to achieve perfect score...
          }
          else {
            definition.correctResponsesPattern.push('');
          }
          definition.correctResponsesPattern[0] += params.answers[i].originalOrder;
        }
        else {
          definition.correctResponsesPattern.push('' + params.answers[i].originalOrder);
        }
      }
    }
  };

  /**
   * Add the response part to an xAPI event
   *
   * @param {H5P.XAPIEvent} xAPIEvent
   *  The xAPI event we will add a response to
   */
  var addResponseToXAPI = function (xAPIEvent) {
    var maxScore = self.getMaxScore();
    var success = (100 * score / maxScore) >= params.behaviour.passPercentage;

    xAPIEvent.setScoredResult(score, maxScore, self, true, success);
    if (params.userAnswers === undefined) {
      calcScore();
    }

    // Add the response
    var response = '';
    for (var i = 0; i < params.userAnswers.length; i++) {
      if (response !== '') {
        response += '[,]';
      }
      response += idMap === undefined ? params.userAnswers[i] : idMap[params.userAnswers[i]];
    }
    xAPIEvent.data.statement.result.response = response;
  };

  /**
   * Create a map pointing from original answers to shuffled answers
   *
   * @return {number[]} map pointing from original answers to shuffled answers
   */
  var getShuffleMap = function() {
    params.answers = H5P.shuffleArray(params.answers);

    // Create a map from the new id to the old one
    var idMap = [];
    for (i = 0; i < params.answers.length; i++) {
      idMap[i] = params.answers[i].originalOrder;
    }
    return idMap;
  };

  // Initialization code
  // Randomize order, if requested
  var idMap;
  // Store original order in answers
  for (i = 0; i < params.answers.length; i++) {
    params.answers[i].originalOrder = i;
  }
  if (params.behaviour.randomAnswers) {
    idMap = getShuffleMap();
  }

  // Start with an empty set of user answers.
  params.userAnswers = [];

  // Restore previous state
  if (contentData && contentData.previousState !== undefined) {

    // Restore answers
    if (contentData.previousState.answers) {
      if (!idMap) {
        params.userAnswers = contentData.previousState.answers;
      }
      else {
        // The answers have been shuffled, and we must use the id mapping.
        for (i = 0; i < contentData.previousState.answers.length; i++) {
          for (var k = 0; k < idMap.length; k++) {
            if (idMap[k] === contentData.previousState.answers[i]) {
              params.userAnswers.push(k);
            }
          }
        }
      }
      calcScore();
    }
  }

  var hasCheckedAnswer = false;

  // Loop through choices
  for (var j = 0; j < params.answers.length; j++) {
    var ans = params.answers[j];

    if (!params.behaviour.singleAnswer) {
      // Set role
      ans.role = 'checkbox';
      ans.tabindex = '0';
      if (params.userAnswers.indexOf(j) !== -1) {
        ans.checked = 'true';
        hasCheckedAnswer = true;
      }
    }
    else {
      // Set role
      ans.role = 'radio';

      // Determine tabindex, checked and extra classes
      if (params.userAnswers.length === 0) {
        // No correct answers
        if (i === 0 || i === params.answers.length) {
          ans.tabindex = '0';
        }
      }
      else if (params.userAnswers.indexOf(j) !== -1) {
        // This is the correct choice
        ans.tabindex = '0';
        ans.checked = 'true';
        hasCheckedAnswer = true;
      }
    }

    // Set default
    if (ans.tabindex === undefined) {
      ans.tabindex = '-1';
    }
    if (ans.checked === undefined) {
      ans.checked = 'false';
    }
  }

  H5P.MultiChoiceCFRD.counter = (H5P.MultiChoiceCFRD.counter === undefined ? 0 : H5P.MultiChoiceCFRD.counter + 1);
  params.role = (params.behaviour.singleAnswer ? 'radiogroup' : 'group');
  params.labelId = 'h5p-mcq' + H5P.MultiChoiceCFRD.counter;

  /**
   * Pack the current state of the interactivity into a object that can be
   * serialized.
   *
   * @public
   */
  this.getCurrentState = function () {
    var state = {};
    if (!idMap) {
      state.answers = params.userAnswers;
    }
    else {
      // The answers have been shuffled and must be mapped back to their
      // original ID.
      state.answers = [];
      for (var i = 0; i < params.userAnswers.length; i++) {
        state.answers.push(idMap[params.userAnswers[i]]);
      }
    }
    return state;
  };

  /**
   * Check if user has given an answer.
   *
   * @param {boolean} [ignoreCheck] Ignore returning true from pressing "check-answer" button.
   * @return {boolean} True if answer is given
   */
  this.getAnswerGiven = function (ignoreCheck) {
    var answered = ignoreCheck ? false : this.answered;
    return answered || params.userAnswers.length > 0 || blankIsCorrect;
  };

  this.getScore = function () {
    return score;
  };

  this.getTitle = function () {
    return H5P.createTitle((this.contentData && this.contentData.metadata && this.contentData.metadata.title) ? this.contentData.metadata.title : 'Multiple Choice');
  };
};

H5P.MultiChoiceCFRD.prototype = Object.create(H5P.QuestionCFRD.prototype);
H5P.MultiChoiceCFRD.prototype.constructor = H5P.MultiChoiceCFRD;

var MultiChoiceQuestion = H5P.MultiChoiceCFRD;

/**
 * Question set. Each round reuses the Multiple Choice question implementation.
 *
 * @param {Object} options
 * @param {number} contentId
 * @param {Object} contentData
 */
function MultiChoiceSet(options, contentId, contentData) {
  if (!(this instanceof MultiChoiceSet)) {
    return new MultiChoiceSet(options, contentId, contentData);
  }

  var self = this;
  var $ = H5P.jQuery;

  this.contentId = contentId;
  this.contentData = contentData;
  this.options = $.extend(true, {}, options || {});
  H5P.QuestionCFRD.call(self, 'multichoice');

  this.playAreaSize = PlayArea ? PlayArea.getDesignSize() : null;
  this.questions = [];
  this.$slides = [];
  this.$nextButtons = [];
  this.roundState = [];
  this.currentIndex = 0;
  this.showingResults = false;

  var sourceQuestions = Array.isArray(this.options.questions) ? this.options.questions : [];
  sourceQuestions = sourceQuestions.filter(function (item) {
    return item && Array.isArray(item.answers);
  });

  // Content saved with the previous single-question structure.
  if (!sourceQuestions.length && Array.isArray(this.options.answers)) {
    sourceQuestions = [{
      question: this.options.question,
      answers: this.options.answers,
      context: this.options.context
    }];
  }

  if (!sourceQuestions.length) {
    sourceQuestions = [{
      question: 'No question text provided',
      answers: [{ text: 'Answer 1', correct: true }]
    }];
  }

  var previous = contentData && contentData.previousState;
  if (previous && Array.isArray(previous.rounds)) {
    this.roundState = previous.rounds;
    if (typeof previous.progress === 'number') {
      this.currentIndex = previous.progress;
    }
    this.showingResults = previous.results === true || this.currentIndex >= sourceQuestions.length;
  }

  if (this.currentIndex < 0 || this.currentIndex > sourceQuestions.length) {
    this.currentIndex = 0;
    this.showingResults = false;
  }

  var contextMode = this.options.contextMode || 'perQuestion';
  var ui = this.options.UI || {};

  this.$playArea = $('<div>', { 'class': 'h5p-mc-play-area h5p-mc-set-play-area' });
  this.$set = $('<div>', { 'class': 'h5p-mc-set' });
  this.$progress = $('<div>', {
    'class': 'h5p-mc-progress',
    'aria-live': 'polite'
  });
  this.$resultsFeedback = $('<div>', {
    'class': 'h5p-mc-feedback-container',
    'tabindex': '-1'
  });
  this.$resultsButtons = $('<div>', {
    'class': 'h5p-mc-button-container'
  });
  this.$results = $('<div>', {
    'class': 'h5p-mc-results-slide',
    'aria-hidden': 'true'
  }).append(
    $('<div>', { 'class': 'h5p-mc-result-container' })
      .append(this.$resultsFeedback)
      .append(this.$resultsButtons)
  );

  this.$playArea.append(this.$set);
  this.$set.append(this.$progress);

  sourceQuestions.forEach(function (item, index) {
    var childOptions = $.extend(true, {}, self.options, item);
    var saved = self.roundState[index] || {};

    delete childOptions.questions;
    delete childOptions.generalContext;
    delete childOptions.contextMode;
    delete childOptions.instructions;
    childOptions.overallFeedback = [];

    if (contextMode === 'general') {
      childOptions.context = $.extend(true, {}, self.options.generalContext || {});
    }
    else if (item.context) {
      childOptions.context = $.extend(true, {}, item.context);
    }
    else {
      delete childOptions.context;
    }

    childOptions.behaviour = $.extend(true, {}, self.options.behaviour || {}, {
      enableRetry: false,
      enableSolutionsButton: false
    });

    var childData = {};
    if (saved.answers) {
      childData.previousState = { answers: saved.answers };
    }

    var question = new MultiChoiceQuestion(childOptions, contentId, childData);

    // H5P.newRunnable assigns libraryInfo only to instances it creates.
    // QuestionCFRD reads libraryInfo.machineName while attaching.
    question.libraryInfo = {
      versionedName: 'H5P.MultiChoiceCFRD 1.0',
      versionedNameNoSpaces: 'H5P.MultiChoiceCFRD-1.0',
      machineName: 'H5P.MultiChoiceCFRD',
      majorVersion: '1',
      minorVersion: '0'
    };
    question.parent = self;
    question.isRoot = function () {
      return false;
    };

    question.subContentId = item.subContentId || ('question-' + (index + 1));
    question.skipAttemptedOnReset = true;
    question.setActivityStarted = function () {};
    question.getRoundDuration = function () {
      var savedRound = self.roundState[index];
      var duration = savedRound && savedRound.duration ? savedRound.duration : 0;
      if (question.roundStartedAt) {
        duration += Math.max(0, (Date.now() - question.roundStartedAt) / 1000);
      }
      return duration;
    };

    question.roundStartedAt = Date.now();
    question.roundChecked = saved.checked === true;

    var $slide = $('<div>', {
      'class': 'h5p-mc-round',
      'data-round': index
    });

    question.on('round-checked', function () {
      self.recordRound(index, true);
      self.updateNavigation();

      var $next = self.$nextButtons[index];
      if ($next && !$next.prop('disabled') && index === self.currentIndex && !self.showingResults) {
        setTimeout(function () {
          $next.trigger('focus');
        }, 0);
      }

      // Restored rounds were already checked, so they must not advance on load.
      if (!question.suppressAnsweredEvent) {
        self.scheduleAutoContinue(index);
      }
    });

    self.questions.push(question);
    self.$slides.push($slide);
    self.$set.append($slide);
  });

  this.$set.append(this.$results);
  this.createSolutionView();
  // QuestionCFRD assigns attach on the instance, which hides the prototype method.
  // Keep that instance function: QuestionCFRD.prototype has no attach.
  // Use the set implementation so each round question is attached to its slide.
  self.questionAttach = self.attach;
  self.attach = function ($container) {
    return MultiChoiceSet.prototype.attach.call(self, $container);
  };

  this.roundState = this.questions.map(function (question, index) {
    return self.roundState[index] || {
      answers: [],
      checked: false,
      score: 0,
      maxScore: question.getMaxScore(),
      duration: 0
    };
  });
}

MultiChoiceSet.prototype = Object.create(H5P.QuestionCFRD.prototype);
MultiChoiceSet.prototype.constructor = MultiChoiceSet;

MultiChoiceSet.prototype.registerDomElements = function () {
  this.setContent(this.$playArea);
  this.addResultButtons();
  this.insertSectionAtElement('feedback', this.$resultsFeedback);
  this.insertSectionAtElement('scorebar', this.$resultsFeedback);
  this.insertSectionAtElement('buttons', this.$resultsButtons);
};

MultiChoiceSet.prototype.addResultButtons = function () {
  var self = this;
  var ui = this.options.UI || {};
  var behaviour = this.options.behaviour || {};

  if (behaviour.enableRetry !== false) {
    this.addButton('try-again', ui.tryAgainButton || 'Retry', function () {
      self.resetTask(true);
    }, false, {
      'aria-label': ui.a11yRetry
    }, {
      confirmationDialog: {
        enable: behaviour.confirmRetryDialog,
        l10n: this.options.confirmRetry,
        instance: this,
        $parentElement: this.$playArea
      }
    });
  }

  if (isTruthy(behaviour.enableSolutionsButton)) {
    this.addButton('show-solution', ui.showSolutionButton || 'Show solution', function () {
      self.openSolutionView();
    }, false, {
      'aria-label': ui.a11yShowSolution
    });
  }
};

MultiChoiceSet.prototype.createSolutionView = function () {
  var self = this;
  var $ = H5P.jQuery;
  var ui = this.options.UI || {};
  var labels = this.options.alternativeLabels;

  this.$solutionView = $('<div>', {
    'class': 'h5p-mc-solution-view',
    'role': 'dialog',
    'aria-modal': 'true',
    'aria-hidden': 'true'
  });

  var $header = $('<div>', { 'class': 'h5p-mc-solution-view-header' });
  this.$solutionTitle = $('<div>', {
    'class': 'h5p-mc-solution-view-title',
    'tabindex': '-1',
    text: ui.solutionViewTitle || 'Solution'
  });
  var $close = $('<button>', {
    type: 'button',
    'class': 'h5p-joubelui-button h5p-mc-close-solution-view',
    'aria-label': (ui.closeButtonLabel || 'Close') + '.'
  });

  $close.on('click', function () {
    self.closeSolutionView();
  });

  $header.append(this.$solutionTitle).append($close);

  var $list = $('<dl>', { 'class': 'h5p-mc-solution-choices' });
  var numberTemplate = ui.solutionListQuestionNumber || 'Question :num';

  this.questions.forEach(function (question, index) {
    var options = question.options || {};
    var answers = Array.isArray(options.answers) ? options.answers : [];
    var correct = [];

    $list.append($('<dt>', {
      'class': 'h5p-mc-solution-question',
      html: '<span class="h5p-hidden-read">' +
        $('<div>').text(numberTemplate.replace(':num', String(index + 1))).html() +
        '</span>' + (options.question || '')
    }));

    answers.forEach(function (answer, answerIndex) {
      if (!answer || !answer.correct) {
        return;
      }

      var html = answer.text || '';
      var prefix = AlternativeLabelModule ?
        AlternativeLabelModule.getAlternativeLabel(answerIndex, labels) :
        '';

      if (prefix && AlternativeLabelModule) {
        html = AlternativeLabelModule.prependLabel(
          '<span class="h5p-mc-alternative-prefix">' + prefix + '</span>',
          '<span class="h5p-mc-alternative-label">' + html + '</span>'
        );
      }

      correct.push($('<dd>', {
        'class': 'h5p-mc-solution-answer',
        html: html
      }));
    });

    correct.forEach(function ($answer, answerIndex) {
      if (answerIndex === correct.length - 1) {
        $answer.addClass('h5p-mc-solution-answer--last');
      }
      $list.append($answer);
    });
  });

  this.$solutionView.append($header).append($list);
  this.$playArea.append(this.$solutionView);

  this.$solutionView.on('keydown', function (event) {
    if (event.keyCode === 27) {
      self.closeSolutionView();
      event.preventDefault();
      return;
    }

    if (event.keyCode !== 9) {
      return;
    }

    var $focusable = self.$solutionView
      .find('button, [href], input, select, textarea, [tabindex]')
      .filter(function () {
        return this.tabIndex >= 0 && !this.disabled && H5P.jQuery(this).is(':visible');
      });

    if (!$focusable.length) {
      return;
    }

    var first = $focusable[0];
    var last = $focusable[$focusable.length - 1];

    if (event.shiftKey && (document.activeElement === first || document.activeElement === self.$solutionTitle[0])) {
      event.preventDefault();
      last.focus();
    }
    else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });
};

MultiChoiceSet.prototype.openSolutionView = function () {
  var self = this;

  this.$solutionView.addClass('visible').attr('aria-hidden', 'false');
  this.$set.attr('aria-hidden', 'true');
  this.$solutionTitle.trigger('focus');

  H5P.jQuery(document).off('keyup.mcsolutionview').on('keyup.mcsolutionview', function (event) {
    if (event.keyCode === 27) {
      self.closeSolutionView();
    }
  });
};

MultiChoiceSet.prototype.closeSolutionView = function () {
  if (!this.$solutionView || !this.$solutionView.hasClass('visible')) {
    return;
  }

  this.$solutionView.removeClass('visible').attr('aria-hidden', 'true');
  this.$set.attr('aria-hidden', 'false');
  H5P.jQuery(document).off('keyup.mcsolutionview');

  if (typeof this.focusButton === 'function') {
    this.focusButton();
  }
};

MultiChoiceSet.prototype.showResults = function () {
  var score = this.getScore();
  var maxScore = this.getMaxScore();
  var ratio = maxScore > 0 ? score / maxScore : 0;
  var ui = this.options.UI || {};
  var behaviour = this.options.behaviour || {};
  var resolved = H5P.QuestionCFRD.resolveOverallFeedback(
    this.options.overallFeedback,
    ratio,
    this.contentId,
    score,
    maxScore,
    { allowHtml: true, omitLead: true }
  );
  var feedbackText = '';

  if (resolved && resolved.html && resolved.html.trim().length > 0) {
    feedbackText = resolved.html
      .replace(/:numcorrect/g, String(score))
      .replace(/:maxscore/g, String(maxScore));
  }

  this.setFeedback(feedbackText, score, maxScore, ui.scoreBarLabel || 'You got :num out of :total points');

  if (resolved && resolved.feedbackBodyFontSize != null && this.$resultsFeedback) {
    this.$resultsFeedback
      .find('.h5p-question-feedback-content-text')
      .css('--h5p-q-feedback-body-size', Number(resolved.feedbackBodyFontSize) + 'em');
  }

  if (score === maxScore) {
    this.hideButton('try-again');
    this.hideButton('show-solution');
  }
  else {
    if (behaviour.enableRetry !== false) {
      this.showButton('try-again');
    }
    else {
      this.hideButton('try-again');
    }

    if (isTruthy(behaviour.enableSolutionsButton)) {
      this.showButton('show-solution');
    }
    else {
      this.hideButton('show-solution');
    }
  }

  applyActivityAppearance(this);
};

MultiChoiceSet.prototype.attach = function ($container) {
  var self = this;
  var $ = H5P.jQuery;

  this.$container = $container;
  this.questionAttach.call(this, $container);
  $container.addClass('h5p-mc-set-root');

  if (this.roundsAttached) {
    this.questions.forEach(function (question, index) {
      question.attach(self.$slides[index]);
      var $buttons = self.$slides[index].children('.h5p-question-buttons').first();
      if ($buttons.length && self.$nextButtons[index]) {
        $buttons.append(self.$nextButtons[index]);
      }
    });
    this.$container.children('.h5p-question-buttons').hide();
    this.showCurrent();
    scheduleDeferredResize(this);
    return;
  }
  this.roundsAttached = true;

  this.questions.forEach(function (question, index) {
    var $slide = self.$slides[index];
    question.attach($slide);

    var resultsLabel = (self.options.UI && self.options.UI.resultsButtonLabel) || 'Finish';
    // Content saved with the previous default should show the new label.
    if (resultsLabel === 'See results') {
      resultsLabel = 'Finish';
    }
    else if (resultsLabel === 'Ver resultados') {
      resultsLabel = 'Finalizar';
    }

    var label = index === self.questions.length - 1 ?
      resultsLabel :
      ((self.options.UI && self.options.UI.nextButtonLabel) || 'Next question');

    var $next = $('<button>', {
      type: 'button',
      'class': 'h5p-joubelui-button h5p-mc-next-button',
      text: label,
      'aria-label': label,
      disabled: true
    });

    $next.on('click', function () {
      if ($next.prop('disabled')) {
        return;
      }
      self.goNext();
    });

    var $buttons = $slide.children('.h5p-question-buttons').first();
    if (!$buttons.length) {
      $buttons = $slide.find('.h5p-question-buttons').first();
    }
    if ($buttons.length) {
      $buttons.append($next);
    }
    else {
      $slide.append($next);
    }

    self.$nextButtons[index] = $next;

    if (self.roundState[index] && self.roundState[index].checked) {
      question.restoreCheckedAnswer();
      question.roundChecked = true;
    }
  });

  this.$container.children('.h5p-question-buttons').hide();

  scheduleInstructionsAttach(this, this.$playArea);
  applyActivityAppearance(this);
  applyActionButtonAppearance(this);

  if (window.ResizeObserver && !this.playAreaResizeObserver) {
    this.playAreaResizeObserver = new ResizeObserver(function () {
      self.trigger('resize');
    });
    this.playAreaResizeObserver.observe(this.$playArea[0]);
  }

  this.on('resize', function (event) {
    if (event && event.data && event.data.repositionOnly) {
      return;
    }

    var design = self.playAreaSize;
    var layout;
    var fontSize;

    if (!self.$playArea || !self.$playArea.length || !PlayArea || !design || !self.$container) {
      return;
    }

    if (!self.$playArea.is(':visible')) {
      return;
    }

    layout = PlayArea.getLayoutDimensions(self.$container[0]);
    fontSize = layout.fontSize + 'px';

    self.$container.css({
      width: layout.widthPx,
      maxWidth: '100%',
      height: layout.heightPx
    });

    self.$playArea.css({
      width: '100%',
      height: '',
      fontSize: fontSize,
      '--mc-scale': layout.scale.toFixed(4)
    });

    refreshInstructionsScale(self);
    applyActivityAppearance(self);
  });

  this.showCurrent();
  scheduleDeferredResize(this);
};

MultiChoiceSet.prototype.recordRound = function (index, checked) {
  var question = this.questions[index];
  var state = question.getCurrentState ? question.getCurrentState() : { answers: [] };
  var previous = this.roundState[index] || {};
  var duration = previous.duration || 0;

  if (checked && question.roundStartedAt) {
    duration += Math.max(0, (Date.now() - question.roundStartedAt) / 1000);
    question.roundStartedAt = null;
  }

  this.roundState[index] = {
    answers: state.answers || [],
    checked: checked === true,
    score: question.getScore(),
    maxScore: question.getMaxScore(),
    duration: duration
  };
};

MultiChoiceSet.prototype.updateNavigation = function () {
  var self = this;

  this.questions.forEach(function (question, index) {
    var $next = self.$nextButtons[index];
    var checked = question.roundChecked === true;
    var $slide = self.$slides[index];

    if ($next) {
      $next.prop('disabled', !checked);
      $next.attr('aria-disabled', checked ? 'false' : 'true');
      $next.toggleClass('h5p-mc-next-button--disabled', !checked);
    }

    $slide.toggleClass('h5p-mc-round--checked', checked);
    $slide.children('.h5p-question-buttons').toggleClass('h5p-question-visible', true);
  });
};

MultiChoiceSet.prototype.updateProgress = function () {
  var ui = this.options.UI || {};
  var template = ui.slideOfTotal || 'Question :num of :total';
  var text = template
    .replace(':num', String(this.currentIndex + 1))
    .replace(':total', String(this.questions.length));

  if (this.showingResults) {
    this.$progress.attr('hidden', 'hidden').text('');
  }
  else {
    this.$progress.removeAttr('hidden').text(text);
  }
};

MultiChoiceSet.prototype.showCurrent = function () {
  var self = this;

  this.$slides.forEach(function ($slide, index) {
    var visible = !self.showingResults && index === self.currentIndex;
    $slide.toggleClass('h5p-mc-round--current', visible);
    $slide.attr('aria-hidden', visible ? 'false' : 'true');
    if (visible) {
      $slide.removeAttr('hidden');
    }
    else {
      $slide.attr('hidden', 'hidden');
    }
  });

  if (this.showingResults) {
    this.$results.addClass('h5p-mc-results-slide--current').removeAttr('hidden').attr('aria-hidden', 'false');
    this.$set.addClass('h5p-mc-set--results');
    this.showResults();
  }
  else {
    this.$results.removeClass('h5p-mc-results-slide--current').attr('hidden', 'hidden').attr('aria-hidden', 'true');
    this.$set.removeClass('h5p-mc-set--results');
    this.closeSolutionView();
  }

  this.updateProgress();
  this.updateNavigation();
  this.trigger('resize');

  if (!this.showingResults && this.questions[this.currentIndex]) {
    this.questions[this.currentIndex].trigger('resize');
  }
};

MultiChoiceSet.prototype.cancelAutoContinue = function () {
  clearTimeout(this.autoContinueTimer);
  this.autoContinueTimer = null;
};

/**
 * Go to the next round after the configured delay, when auto continue is enabled.
 *
 * @param {number} index Round that was just checked
 */
MultiChoiceSet.prototype.scheduleAutoContinue = function (index) {
  var self = this;
  var behaviour = this.options.behaviour || {};
  var question = this.questions[index];

  this.cancelAutoContinue();

  if (!isTruthy(behaviour.autoContinue) || this.showingResults || index !== this.currentIndex) {
    return;
  }

  var isCorrect = question.getScore() >= question.getMaxScore();
  var delay = parseInt(isCorrect ? behaviour.timeoutCorrect : behaviour.timeoutWrong, 10);
  if (isNaN(delay) || delay < 0) {
    delay = 600;
  }

  this.autoContinueTimer = setTimeout(function () {
    self.autoContinueTimer = null;
    if (!self.showingResults && self.currentIndex === index) {
      self.goNext();
    }
  }, delay);
};

MultiChoiceSet.prototype.goNext = function () {
  this.cancelAutoContinue();

  var current = this.questions[this.currentIndex];

  if (!current || !current.roundChecked) {
    return;
  }

  this.recordRound(this.currentIndex, true);

  if (this.currentIndex >= this.questions.length - 1) {
    this.showingResults = true;
    this.currentIndex = this.questions.length;
    this.emitCompleted();
  }
  else {
    this.currentIndex += 1;
    var next = this.questions[this.currentIndex];
    if (next && !next.roundChecked) {
      next.roundStartedAt = Date.now();
    }
  }

  this.showCurrent();

  if (!this.showingResults) {
    var $first = this.$slides[this.currentIndex].find('.h5p-answer').first();
    if ($first.length) {
      $first.trigger('focus');
    }
    this.announce(this.$progress.text());
  }
  else if (this.$resultsFeedback) {
    this.$resultsFeedback.trigger('focus');
    this.announce(this.getResultsAnnouncement());
  }
};

MultiChoiceSet.prototype.announce = function (text) {
  if (!text || typeof this.read !== 'function') {
    return;
  }

  this.read(String(text));
};

MultiChoiceSet.prototype.getResultsAnnouncement = function () {
  var ui = this.options.UI || {};
  var label = ui.scoreBarLabel || 'You got :num out of :total points';
  return label
    .replace(':num', String(this.getScore()))
    .replace(':total', String(this.getMaxScore()));
};

MultiChoiceSet.prototype.resetTask = function () {
  var self = this;

  this.cancelAutoContinue();
  this.closeSolutionView();
  if (typeof this.removeFeedback === 'function') {
    this.removeFeedback();
  }

  this.questions.forEach(function (question, index) {
    question.resetTask(false);
    question.roundChecked = false;
    question.roundStartedAt = Date.now();
    self.roundState[index] = {
      answers: [],
      checked: false,
      score: 0,
      maxScore: question.getMaxScore(),
      duration: 0
    };
  });

  this.currentIndex = 0;
  this.showingResults = false;
  this.showCurrent();

  var $firstAnswer = this.$slides[0] && this.$slides[0].find('.h5p-answer').first();
  if ($firstAnswer && $firstAnswer.length) {
    $firstAnswer.trigger('focus');
  }
  this.announce(this.$progress.text());

  delete this.activityStartTime;
  if (typeof this.setActivityStarted === 'function') {
    this.setActivityStarted();
  }
};

MultiChoiceSet.prototype.getCurrentState = function () {
  var self = this;
  var rounds = this.questions.map(function (question, index) {
    var state = question.getCurrentState ? question.getCurrentState() : { answers: [] };
    var saved = self.roundState[index] || {};
    return {
      answers: state.answers || [],
      checked: question.roundChecked === true,
      score: question.getScore(),
      maxScore: question.getMaxScore(),
      duration: saved.duration || 0
    };
  });

  var hasState = rounds.some(function (round) {
    return round.checked || (round.answers && round.answers.length);
  });

  if (!hasState && !this.showingResults && this.currentIndex === 0) {
    return undefined;
  }

  return {
    progress: this.currentIndex,
    results: this.showingResults,
    rounds: rounds
  };
};

MultiChoiceSet.prototype.getScore = function () {
  return this.questions.reduce(function (sum, question) {
    return sum + (question.roundChecked ? question.getScore() : 0);
  }, 0);
};

MultiChoiceSet.prototype.getMaxScore = function () {
  return this.questions.reduce(function (sum, question) {
    return sum + question.getMaxScore();
  }, 0);
};

MultiChoiceSet.prototype.getAnswerGiven = function () {
  return this.questions.some(function (question) {
    return question.getAnswerGiven();
  });
};

MultiChoiceSet.prototype.getTitle = function () {
  return H5P.createTitle((this.contentData && this.contentData.metadata && this.contentData.metadata.title) ?
    this.contentData.metadata.title :
    'Multiple Choice');
};

MultiChoiceSet.prototype.emitCompleted = function () {
  var score = this.getScore();
  var maxScore = this.getMaxScore();
  var behaviour = this.options.behaviour || {};
  var passPercentage = behaviour.passPercentage === undefined ? 100 : behaviour.passPercentage;
  var success = maxScore > 0 ? (100 * score / maxScore) >= passPercentage : false;
  var event = this.createXAPIEventTemplate('completed');
  var duration = this.roundState.reduce(function (sum, round) {
    return sum + (round && round.duration ? round.duration : 0);
  }, 0);

  event.setScoredResult(score, maxScore, this, true, success);
  if (event.data.statement.result) {
    event.data.statement.result.duration = 'PT' + (Math.round(duration * 100) / 100) + 'S';
  }

  var definition = event.getVerifiedStatementValue(['object', 'definition']);
  definition.type = 'http://adlnet.gov/expapi/activities/cmi.interaction';
  definition.interactionType = 'compound';

  this.trigger(event);
};

MultiChoiceSet.prototype.getTotalDuration = function () {
  return this.roundState.reduce(function (sum, round) {
    return sum + (round && round.duration ? round.duration : 0);
  }, 0);
};

MultiChoiceSet.prototype.getXAPIData = function () {
  var children = this.questions.map(function (question) {
    return question.getXAPIData();
  });

  var score = this.getScore();
  var maxScore = this.getMaxScore();
  var event = this.createXAPIEventTemplate('answered');
  var definition = event.getVerifiedStatementValue(['object', 'definition']);

  definition.type = 'http://adlnet.gov/expapi/activities/cmi.interaction';
  definition.interactionType = 'compound';

  event.setScoredResult(score, maxScore, this, true);
  if (event.data.statement.result) {
    event.data.statement.result.duration = 'PT' + (Math.round(this.getTotalDuration() * 100) / 100) + 'S';
  }

  if (this.parent && (this.parent.contentId || this.parent.subContentId)) {
    event.setContext(this);
  }

  return {
    statement: event.data.statement,
    children: children
  };
};

MultiChoiceSet.prototype.showSolutions = function () {
  if (this.showingResults) {
    this.openSolutionView();
  }
};

Object.keys(MultiChoiceQuestion).forEach(function (key) {
  MultiChoiceSet[key] = MultiChoiceQuestion[key];
});

MultiChoiceSet.Question = MultiChoiceQuestion;
H5P.MultiChoiceCFRD = MultiChoiceSet;
})();
