var H5PPresave = H5PPresave || {};

/**
 * Resolve the presave logic for the content type Multi Choice
 *
 * @param {object} content
 * @param finished
 * @constructor
 */
H5PPresave['H5P.MultiChoiceCFRD'] = function (content, finished) {
  var presave = H5PEditor.Presave;
  var score = 0;
  var questions;

  if (isContentInvalid()) {
    throw new presave.exceptions.InvalidContentSemanticsException('Invalid Multi Choice Error');
  }

  questions = getQuestions();
  questions.forEach(function (question) {
    score += getQuestionMaxScore(question);
  });

  presave.validateScore(score);

  finished({maxScore: score});

  /**
   * Questions in the set, including content saved with one question.
   * @return {object[]}
   */
  function getQuestions() {
    if (Array.isArray(content.questions)) {
      return content.questions.filter(function (question) {
        return question && Array.isArray(question.answers);
      });
    }

    if (Array.isArray(content.answers)) {
      return [{ answers: content.answers }];
    }

    return [];
  }

  /**
   * Maximum score of one question.
   * @param {object} question
   * @return {number}
   */
  function getQuestionMaxScore(question) {
    var correctAnswers;

    if (isSinglePoint()) {
      return 1;
    }

    correctAnswers = question.answers.filter(function (answer) {
      return answer.correct === true;
    });
    return Math.max(correctAnswers.length, 1);
  }

  /**
   * Check if required parameters is present
   * @return {boolean}
   */
  function isContentInvalid() {
    if (Array.isArray(content.questions)) {
      return content.questions.length === 0 || !content.questions.every(function (question) {
        return question && Array.isArray(question.answers);
      });
    }

    return !presave.checkNestedRequirements(content, 'content.answers') || !Array.isArray(content.answers);
  }

  /**
   * Check if content gives one point for all
   * @return {boolean}
   */
  function isSinglePoint() {
    return (presave.checkNestedRequirements(content, 'content.behaviour.singlePoint') && content.behaviour.singlePoint === true) ||
      (presave.checkNestedRequirements(content, 'content.behaviour.type') && content.behaviour.type === 'single');
  }
};
